// Run explicitly with node --test tests/persistence.integration.ts. This never
// connects to an existing cluster or uses an application connection string.
import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Store, type Settings } from "../packages/persistence/src/index.ts"
import { unlock } from "./fixtures/payment.ts"

const sample: Settings = {
  schemaVersion: 1, analysisVersion: "v1", roles: [], rules: [], operations: [], guides: [],
}
const original = Buffer.from("source")
const result = Buffer.from("formatted")
const preview = Buffer.from("rendered")
const derivatives = { watermarked:Buffer.from("marked"),originalWatermarked:Buffer.from("marked original"),report:{} }

test("T10 and T11 storage, lease recovery and restart", async t => {
  const temp = mkdtempSync("/tmp/academy-pg-")
  const data = join(temp,"data")
  const root = join(temp,"private")
  const run = (binary:string, ...args:string[]) => execFileSync(binary, args, { encoding:"utf8" })
  const pg = (...args:string[]) => run("pg_ctl","-D",data,"-l",join(temp,"pg.log"),"-w",...args)
  const sql = (statement:string) =>
    run("psql","-X","-h",temp,"-p","5432","-U","academy","-d","postgres","-Atc",statement).trim()
  const config = { host:temp, port:5432, user:"academy", database:"postgres", ssl:false }
  let store = new Store(config, root,"mock")
  let started = false
  t.after(async () => {
    await store.close()
    if (started) pg("stop","-m","fast")
    rmSync(temp,{ recursive:true, force:true })
  })
  run("initdb","-D",data,"-U","academy","--auth-local=trust","--auth-host=reject","--no-locale","-E","UTF8")
  pg("start","-o",`-k ${temp} -h '' -p 5432`)
  started = true
  await t.test("P24 locks pre-payment sessions without changing usage or expiry", async () => {
    sql("CREATE TABLE migrations (version int PRIMARY KEY)")
    for (let version=1; version<=6; version++) {
      const file = new URL(`../packages/persistence/migrations/00${version}.sql`,import.meta.url)
      sql(readFileSync(file,"utf8") + `\nINSERT INTO migrations VALUES (${version})`)
    }
    const legacy = await store.createSession()
    sql("UPDATE sessions SET change_count=3, expires_at=now()+interval '1 hour'")
    const deadline = sql("SELECT expires_at FROM sessions")
    // Simulate a pre-enforcement result and an unpaid child awaiting a worker.
    await store.upload(legacy,"original",original)
    const current = await store.enqueue(legacy,sample)
    sql(`INSERT INTO artifacts(session_id,id,kind,sha256,size_bytes)
      SELECT id,gen_random_uuid(),'document','legacy',1 FROM sessions;
      INSERT INTO artifacts(session_id,id,kind,sha256,size_bytes)
      SELECT id,gen_random_uuid(),'preview','legacy',1 FROM sessions;
      UPDATE revisions SET state='READY',document_id=(SELECT id FROM artifacts WHERE kind='document'),
        preview_id=(SELECT id FROM artifacts WHERE kind='preview');
      INSERT INTO revisions(session_id,id,original_id,parent_id,settings)
        SELECT session_id,gen_random_uuid(),original_id,id,settings FROM revisions;
      UPDATE sessions SET current_id=job_id,job_id=(SELECT id FROM revisions WHERE parent_id IS NOT NULL)`)
    await Promise.all([store.migrate(), store.migrate()])
    assert.equal(sql("SELECT count(*) FROM migrations"),"10")
    assert.equal(await store.hasAccess(legacy,"mock"),false)
    assert.equal(sql("SELECT expires_at FROM sessions"),deadline)
    assert.equal((await store.status(legacy)).changeCount,3)
    const migrated = await store.status(legacy)
    assert.equal(migrated.currentId,current)
    assert.equal((await store.revision(legacy,migrated.jobId)).state,"FAILED")
    await assert.rejects(store.retry(legacy,migrated.jobId))
    await assert.rejects(store.download(legacy,current,"preview"),/Unavailable/)
    await store.revoke(legacy)
  })
  const a = await store.createSession()
  const b = await store.createSession()
  assert.equal(await store.hasAccess(a,"mock"),false)
  await store.upload(a,"original",original)
  await assert.rejects(store.upload(a,"original",result))
  await store.upload(b,"original",original)
  const guide = await store.upload(a,"guide",Buffer.from("guide"))
  const settings = { ...sample, guides:[guide] }
  await assert.rejects(store.enqueue(b,settings))
  const id = await store.enqueue(a,settings)
  await assert.rejects(store.download(a,id,"document"))
  const claims = (await Promise.all([store.claim(),store.claim()])).filter(Boolean)
  assert.equal(claims.length,1)
  const first = claims[0]!
  assert.equal(await store.renew(first.lease),true)
  sql("UPDATE revisions SET lease_until=now()-interval '1 second'")
  assert.equal(await store.renew(first.lease),false)
  const retry = (await store.claim())!
  assert.equal(retry.attempts,2)
  assert.equal(retry.id,id)
  assert.deepEqual(await store.inputs(retry.lease),{ original,guides:[Buffer.from("guide")] })
  await assert.rejects(store.publish(first.lease,result,preview,derivatives))
  await assert.rejects(store.publish(retry.lease,result,Buffer.alloc(0),derivatives))
  await assert.rejects(store.download(a,id,"document"))
  const winners = await Promise.allSettled([store.publish(retry.lease,result,preview,derivatives),
    store.publish(retry.lease,result,preview,derivatives)])
  assert.equal(winners.filter(w => w.status==="fulfilled").length,1)
  assert.equal(sql("SELECT count(*) FROM revisions WHERE state='READY'"),"1")
  await store.close()
  pg("restart","-m","fast")
  store = new Store(config, root,"mock")
  await store.migrate()
  assert.deepEqual(await store.history(a),[{ id, state:"READY", parent_id:null }])
  await assert.rejects(store.download(a,id,"document"))
  await assert.rejects(store.download(a,id,"pdf"))
  assert.deepEqual(await store.download(a,id,"preview"),derivatives.watermarked)
  await unlock(store,a)
  assert.deepEqual(await store.download(a,id,"document"),result)
  assert.deepEqual(await store.download(a,id,"pdf"),preview)
  assert.deepEqual(await store.history(b),[])
  await assert.rejects(store.download(b,id,"document"))
  await assert.rejects(store.enqueue(b,sample,id))
  await store.enqueue(a,sample,id)
  for (let attempt=1; attempt<=3; attempt++) {
    const next = (await store.claim())!
    assert.equal(next.attempts,attempt)
    assert.deepEqual((await store.inputs(next.lease)).original,original)
    assert.equal(await store.fail(next.lease,true),true)
  }
  assert.equal(await store.claim(),undefined)
  assert.equal((await store.history(a))[1]!.state,"FAILED")
  await assert.rejects(store.retry(a,(await store.history(a))[1]!.id))
  assert.deepEqual(await store.download(a,id,"document"),result)
  const file = sql("SELECT session_id||'/'||id FROM artifacts WHERE kind='document'")
  writeFileSync(join(root,file),"tampered")
  await assert.rejects(store.download(a,id,"document"),/integrity/)
  await store.revoke(a)
  await store.revoke(b)

  await t.test("P27 revoked access blocks claims, usage and publication of paid edits",async () => {
    const owner = await store.createSession()
    await store.upload(owner,"original",original)
    const id = await store.enqueue(owner,sample)
    await store.publish((await store.claim())!.lease,result,preview,derivatives)
    await unlock(store,owner)
    const production = new Store(config,root)
    try {
      assert.equal((await production.status(owner)).paid,false)
      await assert.rejects(production.download(owner,id,"pdf"))
      await assert.rejects(production.enqueue(owner,sample,id))
    } finally { await production.close() }
    await store.enqueue(owner,sample,id)
    sql("UPDATE payment_orders SET state='review' WHERE session_id IS NOT NULL")
    assert.equal(await store.claim(),undefined)
    sql("UPDATE payment_orders SET state='paid' WHERE session_id IS NOT NULL")
    const {lease} = (await store.claim())!
    sql("UPDATE payment_orders SET state='review' WHERE session_id IS NOT NULL")
    await assert.rejects(store.beginStep(lease,{step:"requirements",kind:"openai",reserve:100}))
    assert.equal(sql("SELECT count(*) FROM usage_steps"),"0")
    await assert.rejects(store.publish(lease,result,preview,derivatives))
    assert.equal((await store.status(owner)).currentId,id)
    assert.equal((await store.status(owner)).changeCount,0)
    assert.equal(sql("SELECT count(*) FROM artifacts WHERE kind='document'"),"1")
    await store.revoke(owner)
  })

  await t.test("durable analysis, manual retry and atomic original preview", async () => {
    const owner = await store.createSession()
    const other = await store.createSession()
    await store.authorize(owner)
    await assert.rejects(store.authorize("invalid"))
    await store.upload(owner,"original",original)
    const guide1 = await store.upload(owner,"guide",Buffer.from("one"),"guide1.txt")
    const guide2 = await store.upload(owner,"guide",Buffer.from("two"),"guide2.txt")
    const guides = [guide2,guide1]
    const filenames = await store.guideNames(owner,guides)
    assert.deepEqual(filenames,["guide2.txt","guide1.txt"])
    await assert.rejects(store.guideNames(other,guides))
    const input:Settings = {...sample,guides,request:{
      filenames,notes:"synthetic",
    }}
    await assert.rejects(store.enqueue(owner,{...input,guides:[guide1,guide2]}))
    const id = await store.enqueue(owner,input)
    const {lease} = (await store.claim())!
    await assert.rejects(store.revision(other,id))
    assert.equal(await store.getCache(lease,"test"),undefined)
    await store.setCache(lease,"test",[1,"first"])
    await store.setCache(lease,"test",[2,"second"])
    await store.fail(lease,true)
    await assert.rejects(store.getCache(lease,"test"))
    await assert.rejects(store.setCache(lease,"test","late"))
    await assert.rejects(store.progress(lease,"FORMATTING",{}))
    const second = (await store.claim())!
    assert.deepEqual(await store.getCache(second.lease,"test"),[2,"second"])
    await store.fail(second.lease,false,{error:"FAILED"})
    assert.deepEqual((await store.revision(owner,id)).report,{error:"FAILED"})
    await assert.rejects(store.retry(other,id))
    await store.retry(owner,id)
    const third = (await store.claim())!
    for (const stage of ["FORMATTING","VALIDATING","RENDERING"] as const) {
      await store.progress(third.lease,stage,{stage})
      assert.equal((await store.revision(owner,id)).state,stage)
    }
    await assert.rejects(store.publish(third.lease,result,preview,{...derivatives,originalWatermarked:Buffer.alloc(0)}))
    await assert.rejects(store.download(owner,id,"preview"))
    await store.publish(third.lease,result,preview,{...derivatives,report:{pages:2}})
    assert.deepEqual((await store.revision(owner,id)).report,{pages:2})
    assert.deepEqual(await store.download(owner,id,"preview"),derivatives.watermarked)
    assert.deepEqual(await store.download(owner,id,"originalPreview"),derivatives.originalWatermarked)
    await assert.rejects(store.download(other,id,"originalPreview"))
    await store.upload(other,"original",original)
    await store.enqueue(other,sample)
    const last = (await store.claim())!
    assert.equal(await store.getCache(last.lease,"test"),undefined)
    await store.revoke(owner)
    await store.revoke(other)
    assert.equal(sql("SELECT count(*) FROM analysis_cache"),"0")
  })

  await t.test("interrupted cleanup resumes without restoring access", async () => {
    const owner = await store.createSession()
    await store.upload(owner,"original",original)
    await store.enqueue(owner,sample)
    sql("UPDATE sessions SET revoked=true")
    assert.equal(await store.claim(),undefined)
    assert.deepEqual(await store.history(owner),[])
    assert.equal(await store.cleanup(),1)
    assert.equal(await store.cleanup(),0)
    assert.deepEqual(readdirSync(root),[])
  })

  for (const reason of ["delete","expire"]) {
    for (const state of ["queued","active","ready"]) {
      await t.test(reason+" "+state, async () => {
        const owner = await store.createSession()
        await store.upload(owner,"original",original)
        const revision = await store.enqueue(owner,sample)
        const job = state==="queued" ? undefined : (await store.claim())!
        if (state==="ready") await store.publish(job!.lease,result,preview,derivatives)
        if (reason==="delete") await store.revoke(owner)
        else sql("UPDATE sessions SET expires_at=now()-interval '1 second'")
        assert.deepEqual(await store.history(owner),[])
        await assert.rejects(store.download(owner,revision,"document"))
        if (job) {
          await assert.rejects(store.publish(job.lease,result,preview,derivatives))
          await assert.rejects(store.inputs(job.lease))
          await assert.rejects(store.getCache(job.lease,"test"))
          await assert.rejects(store.setCache(job.lease,"test",{}))
          await assert.rejects(store.progress(job.lease,"FORMATTING",{}))
        }
        assert.equal(await store.claim(),undefined)
        await store.cleanup()
        assert.deepEqual(readdirSync(root),[])
        for (const name of ["sessions","revisions","artifacts"]) assert.equal(sql("SELECT count(*) FROM "+name),"0")
      })
    }
  }
})
