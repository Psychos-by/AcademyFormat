import { createHash, randomBytes, randomUUID } from "node:crypto"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Pool, type PoolClient, type PoolConfig } from "pg"
import { z } from "zod"
import { Assignment, Operation, Rule, StableId } from "@academy/core"

const settings = z.strictObject({
  schemaVersion: z.literal(1),
  analysisVersion: StableId,
  rules: z.array(Rule),
  roles: z.array(Assignment),
  operations: z.array(Operation),
  guides: z.array(z.uuid()),
})
export type Settings = z.infer<typeof settings>
type Kind = "original" | "guide" | "document" | "preview"
type Artifact = { session_id: string, id: string, sha256: string }
type Lease = { id: string, lease: string, attempts: number, settings: Settings }
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex")
const live = "NOT revoked AND expires_at > clock_timestamp()"

function required<T>(row: T | undefined): T {
  if (!row) throw Error("Unavailable")
  return row
}

export class Store {
  readonly #db: Pool
  readonly #root: string
  constructor(config: PoolConfig, root: string) {
    this.#db = new Pool(config)
    // An idle connection can disappear on server restart. pg drops it from
    // the pool. Never emit connection details or credential-bearing errors.
    this.#db.on("error", () => process.emitWarning("Idle database connection closed"))
    this.#root = root
  }
  close() { return this.#db.end() }

  async #transaction<T>(work: (client: PoolClient) => Promise<T>) {
    const client = await this.#db.connect()
    try {
      await client.query("BEGIN")
      const result = await work(client)
      await client.query("COMMIT")
      return result
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally { client.release() }
  }

  async migrate() {
    const sql = await readFile(new URL("../migrations/001.sql", import.meta.url), "utf8")
    await this.#transaction(async db => {
      await db.query("SELECT pg_advisory_xact_lock(780015)")
      await db.query("CREATE TABLE IF NOT EXISTS migrations (version int PRIMARY KEY)")
      if (!(await db.query("SELECT 1 FROM migrations WHERE version = 1")).rowCount) {
        await db.query(sql)
        await db.query("INSERT INTO migrations VALUES (1)")
      }
    })
  }

  async createSession() {
    const credential = randomBytes(32).toString("base64url")
    await this.#db.query("INSERT INTO sessions(credential_hash) VALUES ($1)", [hash(credential)])
    return credential
  }

  async #owner(db: PoolClient, credential: string) {
    return required((await db.query<{ id: string }>(
      `SELECT id FROM sessions WHERE credential_hash = $1 AND ${live} FOR UPDATE`,
      [hash(credential)])).rows[0]).id
  }

  // Session row lock serializes writes against purge. Failed writes are unreachable
  // and any filesystem leftovers are swept with the entire session directory.
  async #write(db: PoolClient, owner: string, kind: Kind, bytes: Uint8Array) {
    if (!bytes.length) throw Error("Empty artifact")
    const id = randomUUID()
    const content = Buffer.from(bytes)
    await db.query("INSERT INTO artifacts(session_id,id,kind,sha256,size_bytes) VALUES ($1,$2,$3,$4,$5)",
      [owner, id, kind, hash(content), content.length])
    await mkdir(join(this.#root, owner), { recursive: true, mode: 0o700 })
    await writeFile(join(this.#root, owner, id), content, { flag: "wx", mode: 0o600, flush: true })
    return id
  }

  async #read(row: Artifact) {
    const bytes = await readFile(join(this.#root, row.session_id, row.id))
    if (hash(bytes) !== row.sha256) throw Error("Artifact integrity failure")
    return bytes
  }

  upload(credential: string, kind: "original" | "guide", bytes: Uint8Array) {
    return this.#transaction(async db => this.#write(db, await this.#owner(db, credential), kind, bytes))
  }

  enqueue(credential: string, input: Settings, parent?: string) {
    const parsed = settings.parse(input)
    return this.#transaction(async db => {
      const owner = await this.#owner(db, credential)
      const guides = await db.query(
        "SELECT id FROM artifacts WHERE session_id=$1 AND kind='guide' AND id=ANY($2::uuid[])",
        [owner, parsed.guides])
      if (guides.rowCount !== parsed.guides.length) throw Error("Unavailable")
      return required((await db.query<{id: string}>(`
        INSERT INTO revisions(session_id,original_id,settings,parent_id)
        SELECT session_id,id,$2,$3 FROM artifacts WHERE session_id=$1 AND kind='original'
          AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM revisions
            WHERE session_id=$1 AND id=$3 AND state='READY'))
        RETURNING id`, [owner, parsed, parent])).rows[0]).id
    })
  }

  async history(credential: string) {
    return (await this.#db.query<{id:string, state:string, parent_id:string|null}>(`
      SELECT r.id,r.state,r.parent_id FROM revisions r JOIN sessions s ON s.id=r.session_id
      WHERE credential_hash=$1 AND ${live} ORDER BY r.created_at,r.id`, [hash(credential)])).rows
  }

  async download(credential: string, revision: string, kind: "document" | "preview") {
    return this.#transaction(async db => {
      const owner = await this.#owner(db, credential)
      const row = required((await db.query<Artifact>(`
        SELECT a.* FROM artifacts a JOIN revisions r USING(session_id)
        WHERE r.session_id=$1 AND r.id=$2 AND r.state='READY'
          AND a.kind=$3 AND a.id IN (r.document_id,r.preview_id)`, [owner, revision, kind])).rows[0])
      return this.#read(row)
    })
  }

  async claim(): Promise<Lease | undefined> {
    await this.#db.query(`UPDATE revisions SET state='FAILED',lease=NULL,lease_until=NULL
      WHERE attempts=3 AND lease_until <= clock_timestamp()`)
    const row = (await this.#db.query<Lease>(`
      WITH candidate AS (
        SELECT r.id FROM revisions r JOIN sessions s ON s.id=r.session_id
        WHERE ${live} AND attempts<3 AND (state='QUEUED' OR lease_until <= clock_timestamp())
        ORDER BY r.created_at,r.id LIMIT 1 FOR UPDATE OF r SKIP LOCKED
      )
      UPDATE revisions r SET state='ANALYZING', attempts=attempts+1,
        lease=gen_random_uuid(), lease_until=clock_timestamp()+interval '60 seconds'
      FROM candidate c WHERE r.id=c.id RETURNING r.id,lease,attempts,settings`)).rows[0]
    if (row) row.settings = settings.parse(row.settings)
    return row
  }

  async inputs(lease: string) {
    const row = required((await this.#db.query<Artifact & {settings:Settings}>(`
      SELECT a.*,r.settings FROM revisions r JOIN sessions s ON s.id=r.session_id
      JOIN artifacts a ON a.id=r.original_id AND r.session_id=a.session_id
      WHERE lease=$1 AND lease_until > clock_timestamp() AND ${live}`, [lease])).rows[0])
    const guides = await this.#db.query<Artifact>(`
      SELECT * FROM artifacts WHERE session_id=$1 AND id=ANY($2::uuid[])
      ORDER BY array_position($2::uuid[],id)`, [row.session_id, row.settings.guides])
    if (guides.rowCount !== row.settings.guides.length) throw Error("Unavailable")
    return { original: await this.#read(row), guides: await Promise.all(guides.rows.map(a => this.#read(a))) }
  }

  async renew(lease: string) {
    return (await this.#db.query(`UPDATE revisions SET lease_until=clock_timestamp()+interval '60 seconds'
      FROM sessions s WHERE s.id=session_id AND ${live} AND lease=$1 AND lease_until > clock_timestamp()`,
      [lease])).rowCount === 1
  }

  async fail(lease: string, retry: boolean) {
    return (await this.#db.query(`UPDATE revisions SET
      state=CASE WHEN $2 AND attempts<3 THEN 'QUEUED' ELSE 'FAILED' END,
      lease=NULL,lease_until=NULL WHERE lease=$1 AND lease_until > clock_timestamp()`,
      [lease, retry])).rowCount === 1
  }

  // Only called by the worker after validation and rendering of the same candidate.
  async publish(lease: string, document: Uint8Array, preview: Uint8Array) {
    return this.#transaction(async db => {
      const owner = required((await db.query<{session_id:string}>(`
        SELECT session_id FROM sessions s JOIN revisions r ON r.session_id=s.id
        WHERE lease=$1 AND lease_until>clock_timestamp() AND ${live} FOR UPDATE OF s,r`, [lease])).rows[0]).session_id
      const doc = await this.#write(db, owner, "document", document)
      const pdf = await this.#write(db, owner, "preview", preview)
      required((await db.query(`UPDATE revisions SET document_id=$2,preview_id=$3,
        state='READY',lease=NULL,lease_until=NULL FROM sessions s
        WHERE s.id=session_id AND lease=$1 AND lease_until>clock_timestamp() AND ${live}
        RETURNING revisions.id`, [lease, doc, pdf])).rows[0])
    })
  }

  async #purge(id: string) {
    await rm(join(this.#root, id), { recursive: true, force: true })
    await this.#db.query("DELETE FROM sessions WHERE id=$1 AND revoked", [id])
  }

  async revoke(credential: string) {
    const result = await this.#db.query<{id:string}>(`
      UPDATE sessions SET revoked=true WHERE credential_hash=$1 RETURNING id`, [hash(credential)])
    for (const {id} of result.rows) await this.#purge(id)
  }

  async cleanup() {
    const result = await this.#db.query<{id:string}>(`
      UPDATE sessions SET revoked=true WHERE revoked OR expires_at<=clock_timestamp() RETURNING id`)
    let failed = false
    for (const {id} of result.rows) {
      // Keep failed revocations as durable tombstones for the next sweep.
      try { await this.#purge(id) } catch { failed = true }
    }
    if (failed) throw Error("Session cleanup incomplete")
    return result.rows.length
  }
}
