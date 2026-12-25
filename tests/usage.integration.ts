import { unlock } from "./fixtures/payment.ts"
import { test } from "node:test"
import assert from "node:assert/strict"
import { openAIProvider } from "@academy/intelligence"
import { Store,type Settings } from "@academy/persistence"
import { createApi,workOnce } from "@academy/server"
import { policyFor } from "../packages/server/src/pricing.ts"
import { temporaryPostgres } from "./fixtures/postgres.ts"
import { fixture } from "./fixtures/docx.ts"

const settings:Settings = {schemaVersion:1,analysisVersion:"v1",roles:[],rules:[],operations:[],guides:[],
  request:{notes:"Private instructions",filenames:[]}}
const usage = {input_tokens:100,input_tokens_details:{cached_tokens:40,cache_write_tokens:20},output_tokens:12}
const model = "gpt-6-luna"
const key = "synthetic-usage-key-for-integration"
const provider = openAIProvider({model,apiKey:"synthetic"})
const cost = 40*100+40*10+20*125+12*500

test("T13 usage, retry, privacy, authorization and concurrent reservations",async t=>{
  const pg = temporaryPostgres()
  const store = new Store(pg.config,pg.root,"mock")
  const app = createApi(store,"openai",key)
  const disabled = createApi(store)
  t.after(async()=>{
    await app.close()
    await disabled.close()
    await store.close()
    pg.stop()
  })
  await store.migrate()
  const owner = await store.createSession()
  await store.upload(owner,"original",fixture("AB"),"private.docx")
  const jobId = await store.enqueue(owner,settings)
  const lookup = (token:string,id=jobId,server=app)=>server.inject({method:"POST",
    url:"/api/admin/usage",headers:{authorization:"Bearer "+token},payload:{jobId:id}})
  assert.equal((await lookup(owner)).statusCode,404)
  assert.equal((await lookup(key,jobId,disabled)).statusCode,404)
  assert.equal((await lookup(key,"invalid")).statusCode,400)
  const mock = t.mock.method(globalThis,"fetch",async (_:unknown,init:RequestInit)=>{
    const payload = JSON.parse(String(init.body))
    const {task,blocks} = JSON.parse(payload.input)
    const pending = (await store.usageReport(jobId)).revisions![0]!.steps
      .find(s=>s.step===task && s.outcome==="pending")
    assert.equal(pending?.reserved,(Buffer.byteLength(String(init.body))+1024)*125+8192*500)
    const result = task==="structure" ? {assignments:blocks.map(({id}:{id:string})=>({id,role:"unknown"}))}
      : {presets:[],removals:[],clearStandard:[],proposals:[],warnings:blocks.map(({id}:{id:string})=>({id,reason:"unsupported"}))}
    return Response.json({status:"completed",usage,output:[{type:"message",role:"assistant",
      status:"completed",content:[{type:"output_text",text:JSON.stringify(result)}]}]})
  })
  await workOnce(store,provider,async()=>{throw Error("synthetic rendering failure")})
  const first = await lookup(key)
  assert.equal(first.statusCode,200)
  assert.match(first.headers["cache-control"] as string,/no-store/)
  assert.doesNotMatch(first.body,/private|Analiza|synthetic/i)
  const calls = mock.mock.callCount()
  assert.ok(calls>=2)
  const total = {calls,input:100*calls,cached:40*calls,writes:20*calls,output:12*calls,cost:cost*calls,unknown:0,reserved:0}
  assert.deepEqual(first.json().total,total)
  assert.equal(first.json().byTask.length,2)
  assert.equal(first.json().byTask[1].total.cost,cost)
  assert.equal(first.json().revisions[0].steps.at(-1).step,"rendering")
  await store.retry(owner,jobId)
  await workOnce(store,provider)
  assert.equal(mock.mock.callCount(),calls)
  const retried = await store.usageReport(jobId)
  const revision = retried.revisions![0]!
  assert.equal(revision.state,"READY")
  assert.equal(revision.steps.filter(s=>s.attempt===2 && s.kind==="cache").length,calls)
  assert.deepEqual(revision.total,total)
  await unlock(store,owner)
  const child = await store.enqueue(owner,settings,jobId)
  await workOnce(store,provider,undefined,policyFor(model,{ACADEMY_DOCUMENT_USD:"0"}))
  assert.equal(mock.mock.callCount(),calls)
  assert.match(String((await store.revision(owner,child)).report.error),/spending limit/)
  const childResponse = await lookup(key,child)
  assert.equal(childResponse.statusCode,200)
  const report = childResponse.json()
  assert.deepEqual(report.total,total)
  assert.equal(report.revisions![1]!.steps.at(-1)!.outcome,"blocked")
  await store.retry(owner,child)
  const lease = (await store.claim())!.lease
  const entry = {step:"requirements",kind:"openai" as const,model,pricing:policyFor(model).pricing!,
    reserve:100000,limits:{revision:100000}}
  const results = await Promise.allSettled([store.beginStep(lease,entry),store.beginStep(lease,entry)])
  assert.equal(results.filter(r=>r.status==="rejected").length,1)
  for (const result of results) if (result.status==="fulfilled") await result.value(false)
  const missing = (await store.usageReport(child)).total!
  assert.equal(missing.reserved,100000)
  assert.equal(missing.unknown,1)
  await assert.rejects(store.beginStep(lease,{...entry,limits:{daily:100000}}))
  const finish = await store.beginStep(lease,{...entry,limits:{}})
  await store.revoke(owner)
  await finish(false,{input:100,cached:40,writes:20,output:12})
  await finish(false,{input:100,cached:40,writes:20,output:12})
  assert.equal((await lookup(key)).statusCode,404)
  assert.equal(pg.sql("SELECT count(*) FROM usage_steps"),"0")
  assert.equal(pg.sql("SELECT count(session_id) FROM usage_days"),"0")
  const day = (await store.usageReport()).days[0]!
  assert.equal(day.writes,20*(calls+1))
  assert.equal(day.cost,cost*(calls+1))
  assert.equal(day.calls,calls+2)
  assert.equal(day.unknown,1)
  assert.equal(day.documents,1)

  const next = await store.createSession()
  await store.upload(next,"original",fixture("A"))
  const unpriced = await store.enqueue(next,settings)
  const nextLease = (await store.claim())!.lease
  const settle = await store.beginStep(nextLease,{kind:"openai",step:"structure",model:"unknown-model"})
  await settle(true,{input:100,cached:40,output:12})
  const partial = await store.usageReport(unpriced)
  assert.equal(partial.total!.input,100)
  assert.equal(partial.total!.unknown,1)
  assert.equal(partial.revisions![0]!.steps[0]!.cost,null)
  await store.revoke(next)
  const last = await store.createSession()
  await store.upload(last,"original",fixture("A"))
  await store.enqueue(last,settings)
  const lastLease = (await store.claim())!.lease
  await assert.rejects(store.beginStep(lastLease,{...entry,limits:{daily:1e9}}))
  const localLimit = await store.beginStep(lastLease,{...entry,limits:{document:1e9}})
  await localLimit(true,{input:100,cached:40,output:12})
  await store.revoke(last)
})
