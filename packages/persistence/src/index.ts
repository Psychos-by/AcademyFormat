import { beginStep, finishStep, usageReport } from "./usage.ts"
export type { Pricing, Limits } from "./usage.ts"
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Pool, type PoolClient, type PoolConfig } from "pg"
import { z } from "zod"
import { Assignment, Operation, Rule, StableId } from "@academy/core"

export type Order = {
  id:string, mode:"mock"|"test"|"live", currency:"PLN"|"EUR", amount:number
}

type Report = Record<string,unknown>
const cacheKey = z.string().min(1).max(256)
const filename = z.string().min(1).max(255).regex(/^[^\x00-\x1f/\\]+$/)
const request = z.object({
  preset:StableId.optional(), notes:z.string().max(100_000), filenames:z.array(filename).max(20),
})
// Explicit serialization ensures array values use JSON rather than PG array syntax.
function json(value:unknown) {
  const serialized = JSON.stringify(value)
  if (serialized === undefined) throw Error("Invalid JSON")
  return serialized
}

const settings = z.strictObject({
  schemaVersion: z.literal(1),
  analysisVersion: StableId,
  rules: z.array(Rule),
  roles: z.array(Assignment),
  operations: z.array(Operation),
  guides: z.array(z.uuid()).max(20),
  request: request.optional(),
})
export type Settings = z.infer<typeof settings>
type Kind = "original" | "guide" | "document" | "preview" | "watermarked"
type Delivery = "document" | "pdf" | "preview" | "originalPreview"
type Artifact = { session_id: string, id: string, sha256: string }
type Lease = { sessionId:string, id: string, lease: string, attempts: number, settings: Settings }
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex")
const live = "NOT revoked AND expires_at > clock_timestamp()"

function required<T>(row: T | undefined): T {
  if (!row) throw Error("Unavailable")
  return row
}

export class Store {
  readonly #db: Pool
  readonly #root: string
  readonly #mode:Order["mode"]
  constructor(config: PoolConfig, root: string, mode:Order["mode"]="live") {
    this.#mode = mode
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

  usageReport(jobId?:string) { return usageReport(this.#db,jobId) }

  async beginStep(lease:string,entry:Parameters<typeof beginStep>[2]) {
    const ticket = await this.#transaction(db=>beginStep(db,lease,entry,this.#mode))
    if (ticket.blocked) throw Error("AI budget exceeded")
    let settlement:Promise<void>|undefined
    return (ok:boolean,tokens?:Parameters<typeof finishStep>[3]) =>
      settlement ??= this.#transaction(db=>finishStep(db,ticket,ok,tokens))
  }

  async migrate() {
    const migrations = await Promise.all(["001","002","003","004","005","006","007","008","009","010"].map(version =>
      readFile(new URL("../migrations/"+version+".sql", import.meta.url), "utf8")))
    await this.#transaction(async db => {
      await db.query("SELECT pg_advisory_xact_lock(780015)")
      await db.query("CREATE TABLE IF NOT EXISTS migrations (version int PRIMARY KEY)")
      for (const [i,sql] of migrations.entries()) {
        if ((await db.query("SELECT 1 FROM migrations WHERE version=$1",[i+1])).rowCount) continue
        await db.query(sql)
        await db.query("INSERT INTO migrations VALUES ($1)",[i+1])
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
  async #write(db: PoolClient, owner: string, kind: Kind, bytes: Uint8Array, name?:string) {
    if (!bytes.length) throw Error("Empty artifact")
    const id = randomUUID()
    const content = Buffer.from(bytes)
    await db.query("INSERT INTO artifacts(session_id,id,kind,sha256,size_bytes,filename) VALUES ($1,$2,$3,$4,$5,$6)",
      [owner, id, kind, hash(content), content.length, filename.optional().parse(name)])
    await mkdir(join(this.#root, owner), { recursive: true, mode: 0o700 })
    await writeFile(join(this.#root, owner, id), content, { flag: "wx", mode: 0o600, flush: true })
    return id
  }

  async #read(row: Artifact) {
    const bytes = await readFile(join(this.#root, row.session_id, row.id))
    if (hash(bytes) !== row.sha256) throw Error("Artifact integrity failure")
    return bytes
  }

  upload(credential: string, kind: "original" | "guide", bytes: Uint8Array, name?:string) {
    return this.#transaction(async db => {
      const owner = await this.#owner(db,credential)
      if (kind === "guide" && (await db.query(
        "SELECT id FROM artifacts WHERE session_id=$1 AND kind='guide' OFFSET 19 LIMIT 1",[owner]
      )).rowCount) throw Error("Guide limit")
      return this.#write(db,owner,kind,bytes,name)
    })
  }

  enqueue(credential: string, input: Settings, parent?: string, requestId?:string) {
    const parsed = settings.parse(input)
    return this.#transaction(async db => {
      const owner = await this.#owner(db, credential)
      if (parent) await this.#requirePaid(db,owner)
      if (requestId) {
        const previous = (await db.query(`
          SELECT r.id, (r.parent_id IS NOT DISTINCT FROM $3::uuid AND settings=$4::jsonb
            AND r.id IN (s.current_id,s.job_id)) AS matches
          FROM revisions r JOIN sessions s ON s.id=r.session_id
          WHERE session_id=$1 AND request_id=$2`,[owner,requestId,parent,json(parsed)])).rows[0]
        if (previous) {
          if (!previous.matches) throw Error("Conflict")
          return previous.id as string
        }
      }
      const available = await db.query(`
        SELECT s.change_count FROM sessions s LEFT JOIN revisions j ON j.id=s.job_id
        WHERE s.id=$1 AND current_id IS NOT DISTINCT FROM $2::uuid
          AND (job_id IS NULL OR ($2::uuid IS NOT NULL AND j.state='FAILED'))
          AND ${live}`,[owner,parent])
      if (!available.rowCount) throw Error("Conflict")
      if (parent && available.rows[0].change_count >= 10) throw Error("Correction limit")
      const guides = await this.#guides(db,owner,parsed.guides)
      const names = parsed.request?.filenames
      if (names && (names.length !== guides.length || guides.some((name,i) => names[i] !== name))) {
        throw Error("Unavailable")
      }
      const id = required((await db.query<{id: string}>(`
        INSERT INTO revisions(session_id,original_id,settings,parent_id,request_id)
        SELECT session_id,id,$2,$3,$4 FROM artifacts WHERE session_id=$1 AND kind='original'
          AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM revisions
            WHERE session_id=$1 AND id=$3 AND state='READY'))
        RETURNING id`, [owner, parsed, parent,requestId])).rows[0]).id
      await db.query("UPDATE sessions SET job_id=$2 WHERE id=$1",[owner,id])
      return id
    })
  }

  async authorize(credential: string) {
    required((await this.#db.query(`SELECT 1 FROM sessions WHERE credential_hash=$1 AND ${live}`,
      [hash(credential)])).rows[0])
  }

  async #requirePaid(db:PoolClient, owner:string) {
    required((await db.query(`SELECT 1 FROM sessions WHERE id=$1 AND ${live} AND paid_order(id,$2)`,
      [owner,this.#mode])).rows[0])
  }

  async hasAccess(credential:string, mode:Order["mode"]) {
    return required((await this.#db.query<{paid:boolean}>(`
      SELECT paid_order(id,$2) AS paid FROM sessions WHERE credential_hash=$1 AND ${live}`,
      [hash(credential),mode])).rows[0]).paid
  }

  reserveOrder(credential:string, price:Omit<Order,"id">) {
    return this.#transaction(async db => {
      const owner = await this.#owner(db,credential)
      // A retry keeps the original quote even across server price changes.
      return required((await db.query<Order>(`
        INSERT INTO payment_orders(session_id,mode,currency,amount)
        SELECT s.id,$2,$3,$4 FROM sessions s JOIN revisions r ON r.id=s.current_id
        WHERE s.id=$1 AND ${live} AND r.state='READY'
          AND NOT EXISTS (SELECT FROM payment_orders WHERE session_id=s.id AND state='refunded')
        ON CONFLICT (session_id) WHERE state IN ('open','paid')
        DO UPDATE SET amount=payment_orders.amount
        WHERE payment_orders.state='open' AND payment_orders.currency=$3 AND payment_orders.mode=$2
        RETURNING id,mode,currency,amount`,[owner,price.mode,price.currency,price.amount])).rows[0])
    })
  }

  checkoutAttempt(credential:string, order:Order, origin:string, expiredId?:string) {
    return this.#transaction(async db => {
      const owner = await this.#owner(db,credential)
      const session = required((await db.query<{job:string,deadline:Date}>(`
        SELECT root.id AS job,s.expires_at AS deadline FROM sessions s
        JOIN payment_orders o ON o.session_id=s.id
        JOIN revisions r ON r.id=s.current_id
        JOIN revisions root ON root.session_id=s.id AND root.parent_id IS NULL
        WHERE s.id=$1 AND o.id=$2 AND o.state='open' AND o.mode=$3 AND ${live}
          AND r.state='READY' AND r.watermarked_id IS NOT NULL
        FOR UPDATE OF o`,[owner,order.id,this.#mode])).rows[0])
      // A stale concurrent expiry notification may only retire its own attempt.
      if (expiredId) await db.query(`UPDATE checkout_attempts SET expired=true
        WHERE order_id=$1 AND id=$2 AND checkout_id IS NOT NULL`,[order.id,expiredId])
      const fields = `id AS "attemptId",checkout_id AS "checkoutId",return_origin AS origin,
        floor(extract(epoch FROM expires_at))::float8 AS "expiresAt"`
      type Attempt = {attemptId:string,checkoutId:string|null,origin:string,expiresAt:number}
      const existing = (await db.query<Attempt>(`SELECT ${fields} FROM checkout_attempts
        WHERE order_id=$1 AND NOT expired`,[order.id])).rows[0]
      const attempt = existing ?? required((await db.query<Attempt>(`
        INSERT INTO checkout_attempts(order_id,return_origin,expires_at)
        SELECT $1,$2,least($3::timestamptz,now()+interval '1 hour')
        WHERE $3::timestamptz > now()+interval '31 minutes'
        RETURNING ${fields}`,[order.id,origin,session.deadline])).rows[0])
      const {origin:site,...details} = attempt
      return {...order,...details,returnUrl:site+"/?job="+session.job}
    })
  }

  bindCheckout(credential:string, attemptId:string, checkoutId:string) {
    return this.#transaction(async db => {
      const owner = await this.#owner(db,credential)
      required((await db.query(`
        UPDATE checkout_attempts a SET checkout_id=$3 FROM payment_orders o
        WHERE o.id=a.order_id AND o.session_id=$1 AND o.state='open' AND o.mode=$4
          AND a.id=$2 AND NOT a.expired AND (a.checkout_id IS NULL OR a.checkout_id=$3)
        RETURNING a.id`,[owner,attemptId,checkoutId,this.#mode])).rows[0])
    })
  }

  async paymentAttempt(filter:{credential:string}|{attemptId:string}|{paymentId:string}) {
    const [where,value] = "credential" in filter
      ? [`s.credential_hash=$2 AND NOT s.revoked AND s.expires_at>clock_timestamp()`,hash(filter.credential)]
      : "attemptId" in filter ? ["a.id=$2",filter.attemptId] : ["a.payment_id=$2",filter.paymentId]
    return (await this.#db.query<Order & {
      attemptId:string|null,checkoutId:string|null,expiresAt:number,outcome:string|null,state:string
    }>(`SELECT o.id,o.mode,o.currency,o.amount,o.state,a.id AS "attemptId",a.checkout_id AS "checkoutId",
        floor(extract(epoch FROM a.expires_at))::float8 AS "expiresAt",a.outcome
      FROM payment_orders o LEFT JOIN sessions s ON s.id=o.session_id
      LEFT JOIN checkout_attempts a ON a.order_id=o.id
      WHERE o.mode=$1 AND ${where}
      ORDER BY (a.payment_id=o.payment_id) DESC NULLS LAST,a.expired,a.created_at DESC LIMIT 1`,
      [this.#mode,value])).rows[0]
  }

  settle(attempt:Order & {attemptId:string,checkoutId:string},
    result:{status:"open"|"pending"|"expired"|"failed"|"paid"|"refunded",paymentId?:string},eventId?:string) {
    return this.#transaction(async db=>{
      if (attempt.mode!==this.#mode) throw Error("Payment mismatch")
      const order = await this.#lockOrder(db,attempt)
      const row = required((await db.query<{payment_id:string|null,expired:boolean,outcome:string|null}>(`
        SELECT payment_id,expired,outcome FROM checkout_attempts
        WHERE id=$1 AND order_id=$2 AND (checkout_id IS NULL OR checkout_id=$3) FOR UPDATE`,
        [attempt.attemptId,attempt.id,attempt.checkoutId])).rows[0])
      if (eventId) {
        const inserted = await db.query(`INSERT INTO payment_events(mode,event_id,attempt_id)
          VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,[this.#mode,eventId,attempt.attemptId])
        if (!inserted.rowCount) return
      }
      const {status,paymentId} = result
      const settled = status==="paid" || status==="refunded"
      if (settled && (!paymentId || (row.payment_id && row.payment_id!==paymentId))) throw Error("Payment mismatch")
      if (row.outcome==="refunded" || (!settled && (row.payment_id || row.expired))) return
      await db.query(`UPDATE checkout_attempts SET checkout_id=$2,outcome=$3,payment_id=$4,
        expired=expired OR $3 IN ('failed','expired') WHERE id=$1`,
        [attempt.attemptId,attempt.checkoutId,status,settled ? paymentId : null])
      if (!settled || !paymentId) return
      if (status==="refunded") {
        const revoked = await db.query(`UPDATE payment_orders SET state='refunded',payment_id=$2
          WHERE id=$1 AND (payment_id=$2 OR (payment_id IS NULL AND NOT EXISTS (
            SELECT FROM checkout_attempts newer JOIN checkout_attempts prior ON prior.order_id=newer.order_id
            WHERE prior.id=$3 AND newer.created_at>prior.created_at
          )))`,[attempt.id,paymentId,attempt.attemptId])
        if (revoked.rowCount && order.state==="paid") {
          await db.query(`UPDATE revisions r SET state='FAILED',lease=NULL,lease_until=NULL,
            report='{"error":"Payment refunded"}' FROM sessions s
            WHERE s.id=$1 AND r.id=s.job_id AND r.parent_id IS NOT NULL
              AND r.state IN ('QUEUED','ANALYZING','FORMATTING','VALIDATING','RENDERING')`,[order.session_id])
        }
      } else if (order.state==="open") {
        await this.#grant(db,attempt.id,order.session_id,paymentId)
      }
    })
  }

  async #lockOrder(db:PoolClient,order:Order) {
    // Match checkout and deletion lock order, including after a purge detaches the order.
    await db.query(`SELECT s.id FROM sessions s JOIN payment_orders o ON o.session_id=s.id
      WHERE o.id=$1 FOR UPDATE OF s`,[order.id])
    return required((await db.query<{session_id:string|null,state:string,payment_id:string|null}>(`
      SELECT session_id,state,payment_id FROM payment_orders
      WHERE id=$1 AND mode=$2 AND currency=$3 AND amount=$4 FOR UPDATE`,
      [order.id,order.mode,order.currency,order.amount])).rows[0])
  }

  async #grant(db:PoolClient,id:string,owner:string|null,paymentId:string) {
    const granted = await db.query(`UPDATE sessions SET change_count=0
      WHERE id=$1 AND ${live} AND current_id IS NOT NULL`,[owner])
    const state = granted.rowCount ? "paid" : "review"
    await db.query("UPDATE payment_orders SET state=$2,payment_id=$3 WHERE id=$1",[id,state,paymentId])
    return state
  }

  // Only for the server adapter's verified, fully paid and unrefunded snapshot.
  recordPurchase(order:Order, paymentId:string) {
    return this.#transaction(async db => {
      const row = await this.#lockOrder(db,order)
      if (row.state !== "open") {
        if (row.payment_id !== paymentId) throw Error("Conflicting payment")
        return "duplicate"
      }
      return this.#grant(db,order.id,row.session_id,paymentId)
    })
  }

  async #guides(db:PoolClient, owner:string, ids:string[]) {
    const names = await db.query<{filename:string|null}>(`
      SELECT filename FROM artifacts WHERE session_id=$1 AND kind='guide' AND id=ANY($2::uuid[])
      ORDER BY array_position($2::uuid[],id)`, [owner, ids])
    if (names.rowCount !== ids.length) throw Error("Unavailable")
    return names.rows.map(row => row.filename)
  }

  async guideNames(credential: string, ids: string[]): Promise<string[]> {
    return this.#transaction(async db => {
      const names = await this.#guides(db,await this.#owner(db,credential),ids)
      return names.map(name => required(name ?? undefined))
    })
  }

  async revision(credential: string, id: string) {
    return required((await this.#db.query<{
      id:string, state:string, report:Report, attempts:number
    }>(`SELECT r.id,state,report,attempts
         FROM revisions r JOIN sessions s ON s.id=r.session_id
         WHERE r.id=$1 AND r.id IN (s.current_id,s.job_id) AND credential_hash=$2 AND ${live}`,
      [id,hash(credential)])).rows[0])
  }

  async status(credential:string) {
    return required((await this.#db.query(`
      SELECT (SELECT filename FROM artifacts WHERE session_id=s.id AND kind='original') AS filename,
        s.expires_at AS "expiresAt",current_id AS "currentId",job_id AS "jobId",change_count AS "changeCount",
        paid_order(s.id,$2) AS paid,
        (paid_order(s.id,$2) AND r.parent_id IS NOT NULL AND (job_id IS NULL OR j.state='FAILED')) AS "canUndo"
      FROM sessions s LEFT JOIN revisions r ON r.id=current_id LEFT JOIN revisions j ON j.id=job_id
      WHERE credential_hash=$1 AND ${live}`,[hash(credential),this.#mode])).rows[0])
  }

  undo(credential:string, expected:string) {
    return this.#transaction(async db=>{
      const owner = await this.#owner(db,credential)
      await this.#requirePaid(db,owner)
      const moved = await db.query(`
        UPDATE sessions s SET current_id=r.parent_id,job_id=NULL FROM revisions r
        WHERE s.id=$1 AND current_id=$2 AND r.id=current_id AND r.parent_id IS NOT NULL
          AND (job_id IS NULL OR EXISTS (SELECT 1 FROM revisions WHERE id=job_id AND state='FAILED'))
        RETURNING current_id AS "currentId", change_count AS "changeCount"`,[owner,expected])
      if (!moved.rowCount) throw Error("Conflict")
      return moved.rows[0]
    })
  }

  async progress(lease:string, state:"FORMATTING"|"VALIDATING"|"RENDERING", report:Report) {
    required((await this.#db.query(`UPDATE revisions SET state=$2,report=$3::jsonb
      FROM sessions s WHERE s.id=session_id AND ${live} AND lease=$1 AND lease_until>clock_timestamp()
      RETURNING revisions.id`,[lease,state,json(report)])).rows[0])
  }

  retry(credential:string, id:string) {
    return this.#transaction(async db=>{
      const owner = await this.#owner(db,credential)
      required((await db.query(`UPDATE revisions r SET state='QUEUED',report='{}'
        FROM sessions s WHERE s.id=r.session_id AND s.id=$1 AND ${live}
          AND r.id=$2 AND job_id=r.id AND state='FAILED' AND attempts<3
          AND r.parent_id IS NOT DISTINCT FROM s.current_id
          AND (r.parent_id IS NULL OR paid_order(s.id,$3)) RETURNING r.id`,[owner,id,this.#mode])).rows[0])
    })
  }

  async getCache(lease:string, key:string): Promise<unknown|undefined> {
    const row = required((await this.#db.query<{payload:unknown,cache_key:string|null}>(`
      SELECT c.payload,c.cache_key FROM revisions r JOIN sessions s ON s.id=r.session_id
      LEFT JOIN analysis_cache c ON c.session_id=r.session_id AND c.cache_key=$2
      WHERE lease=$1 AND lease_until>clock_timestamp() AND ${live}`, [lease,cacheKey.parse(key)])).rows[0])
    return row.cache_key === null ? undefined : row.payload
  }

  async setCache(lease:string, key:string, value:unknown) {
    // Take the revision lock before writing so that an old lease cannot update
    // analysis after a retry, review handoff, deletion or publication.
    required((await this.#db.query(`
      INSERT INTO analysis_cache(session_id,cache_key,payload)
      SELECT r.session_id,$2,$3::jsonb FROM revisions r JOIN sessions s ON s.id=r.session_id
      WHERE lease=$1 AND lease_until>clock_timestamp() AND ${live} FOR UPDATE OF s,r
      ON CONFLICT (session_id,cache_key) DO UPDATE SET payload=EXCLUDED.payload
      RETURNING cache_key`, [lease,cacheKey.parse(key),json(value)])).rows[0])
  }

  async history(credential: string) {
    return (await this.#db.query<{id:string, state:string, parent_id:string|null}>(`
      SELECT r.id,r.state,r.parent_id FROM revisions r JOIN sessions s ON s.id=r.session_id
      WHERE credential_hash=$1 AND ${live} ORDER BY r.created_at,r.id`, [hash(credential)])).rows
  }

  async download(credential: string, revision: string, kind: Delivery) {
    return (await this.downloadFile(credential,revision,kind)).bytes
  }

  async downloadFile(credential: string, revision: string, kind: Delivery) {
    return this.#transaction(async db => {
      const owner = await this.#owner(db, credential)
      if (kind==="document" || kind==="pdf") await this.#requirePaid(db,owner)
      // Count only completed versions, including previous branches after Undo.
      const row = required((await db.query<Artifact & {original_name:string|null, version:number}>(`
        SELECT a.*, original.filename AS original_name,
          (SELECT count(*)::int FROM revisions v WHERE v.session_id=r.session_id AND v.state='READY'
            AND (v.created_at,v.id)<=(r.created_at,r.id)) AS version
        FROM artifacts a JOIN revisions r USING(session_id)
        JOIN artifacts original ON original.session_id=r.session_id AND original.id=r.original_id
        WHERE r.session_id=$1 AND r.id=$2 AND r.state='READY' AND r.id=(SELECT current_id FROM sessions WHERE id=$1 AND ${live})
          AND a.id=CASE $3::text WHEN 'document' THEN r.document_id
            WHEN 'pdf' THEN r.preview_id WHEN 'preview' THEN r.watermarked_id
            WHEN 'originalPreview' THEN r.original_watermarked_id END
          AND a.kind=CASE $3::text WHEN 'document' THEN 'document'
            WHEN 'pdf' THEN 'preview' ELSE 'watermarked' END`, [owner, revision, kind])).rows[0])
      return {bytes:await this.#read(row),filename:row.original_name,version:row.version}
    })
  }

  async claim(): Promise<Lease | undefined> {
    await this.#db.query(`UPDATE revisions SET state='FAILED',lease=NULL,lease_until=NULL
      WHERE attempts=3 AND lease_until <= clock_timestamp()`)
    const row = (await this.#db.query<Lease>(`
      WITH candidate AS (
        SELECT r.id FROM revisions r JOIN sessions s ON s.id=r.session_id
        WHERE ${live} AND (r.parent_id IS NULL OR paid_order(s.id,$1)) AND attempts<3 AND (state='QUEUED' OR lease_until <= clock_timestamp())
        ORDER BY r.created_at,r.id LIMIT 1 FOR UPDATE OF r SKIP LOCKED
      )
      UPDATE revisions r SET state='ANALYZING', attempts=attempts+1,
        lease=gen_random_uuid(), lease_until=clock_timestamp()+interval '60 seconds'
      FROM candidate c WHERE r.id=c.id RETURNING r.session_id AS "sessionId",r.id,lease,attempts,settings`,[this.#mode])).rows[0]
    if (row) row.settings = settings.parse(row.settings)
    return row
  }

  async inputs(lease: string) {
    const row = required((await this.#db.query<Artifact & {settings:Settings,prior:Report|null}>(`
      SELECT a.*,r.settings,(SELECT report FROM revisions WHERE id=r.parent_id) AS prior
      FROM revisions r JOIN sessions s ON s.id=r.session_id
      JOIN artifacts a ON a.id=r.original_id AND r.session_id=a.session_id
      WHERE lease=$1 AND lease_until > clock_timestamp() AND ${live}`, [lease])).rows[0])
    const guides = await this.#db.query<Artifact>(`
      SELECT * FROM artifacts WHERE session_id=$1 AND id=ANY($2::uuid[])
      ORDER BY array_position($2::uuid[],id)`, [row.session_id, row.settings.guides])
    if (guides.rowCount !== row.settings.guides.length) throw Error("Unavailable")
    return { ...(row.prior ? {prior:row.prior} : {}), original: await this.#read(row), guides: await Promise.all(guides.rows.map(a => this.#read(a))) }
  }

  async renew(lease: string) {
    return (await this.#db.query(`UPDATE revisions SET lease_until=clock_timestamp()+interval '60 seconds'
      FROM sessions s WHERE s.id=session_id AND ${live} AND lease=$1 AND lease_until > clock_timestamp()`,
      [lease])).rowCount === 1
  }

  async fail(lease: string, retry: boolean, report?:Report) {
    return (await this.#db.query(`UPDATE revisions SET
      state=CASE WHEN $2 AND attempts<3 THEN 'QUEUED' ELSE 'FAILED' END,
      lease=NULL,lease_until=NULL,report=COALESCE($3::jsonb,report)
      FROM sessions s WHERE s.id=session_id AND ${live} AND lease=$1 AND lease_until > clock_timestamp()`,
      [lease, retry, report && json(report)])).rowCount === 1
  }

  // Only called by the worker after validation and rendering of the same candidate.
  async publish(lease: string, document: Uint8Array, preview: Uint8Array,
    extra: {watermarked:Uint8Array, originalWatermarked:Uint8Array, report:Report}) {
    return this.#transaction(async db => {
      const owner = required((await db.query<{session_id:string}>(`
        SELECT session_id FROM sessions s JOIN revisions r ON r.session_id=s.id
        WHERE lease=$1 AND lease_until>clock_timestamp() AND ${live}
          AND (r.parent_id IS NULL OR paid_order(s.id,$2)) FOR UPDATE OF s,r`, [lease,this.#mode])).rows[0]).session_id
      const doc = await this.#write(db, owner, "document", document)
      const pdf = await this.#write(db, owner, "preview", preview)
      const marked = await this.#write(db,owner,"watermarked",extra.watermarked)
      const original = await this.#write(db,owner,"watermarked",extra.originalWatermarked)
      const published = required((await db.query(`UPDATE revisions SET document_id=$2,preview_id=$3,
        watermarked_id=$4,original_watermarked_id=$5,report=$6::jsonb,
        state='READY',lease=NULL,lease_until=NULL FROM sessions s
        WHERE s.id=session_id AND lease=$1 AND lease_until>clock_timestamp() AND ${live}
        AND s.job_id=revisions.id AND s.current_id IS NOT DISTINCT FROM revisions.parent_id
        AND (revisions.parent_id IS NULL OR paid_order(s.id,$7))
        RETURNING revisions.id`, [lease,doc,pdf,marked,original,json(extra.report),this.#mode])).rows[0])
      await db.query(`UPDATE usage_steps SET outcome='success'
        WHERE revision_id=$1 AND step='publication' AND outcome='pending'
        AND attempt=(SELECT attempts FROM revisions WHERE id=$1)`,[published.id])
      await db.query(`UPDATE sessions SET current_id=$2,job_id=NULL,
        change_count=change_count+CASE WHEN current_id IS NULL THEN 0 ELSE 1 END
        WHERE id=$1`,[owner,published.id])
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
