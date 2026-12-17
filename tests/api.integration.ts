import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { once } from "node:events"
import { setTimeout as sleep } from "node:timers/promises"
import { execFileSync, spawn } from "node:child_process"
import { mkdtempSync, rmSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { createApi, workOnce } from "@academy/server"
import { FakeProvider } from "@academy/intelligence"
import { Store } from "@academy/persistence"
import { prepareRevision } from "@academy/preview"
import { fixture } from "./fixtures/docx.ts"

const sha = (bytes:Uint8Array) => createHash("sha256").update(bytes).digest("hex")
const provider = new FakeProvider(req => req.task==="structure"
  ? {assignments:req.blocks.map(b=>({id:b.id,role:b.text==="Analiza wyników." ? "body":"unknown"}))}
  : {warnings:[],proposals:req.blocks.map(b=>({id:b.id,target:"body",feature:"fontSizePt",
    value:b.text.includes("14") ? 14 : 12}))})

test("P12 native API and worker", async t=>{
  const temp = mkdtempSync("/tmp/academy-api-")
  const data = join(temp,"data")
  const root = join(temp,"private")
  const run = (binary:string, ...args:string[]) => execFileSync(binary, args, { encoding:"utf8" })
  const pg = (...args:string[]) => run("pg_ctl","-D",data,"-l",join(temp,"pg.log"),"-w",...args)
  const sql = (statement:string) =>
    run("psql","-X","-h",temp,"-p","5432","-U","academy","-d","postgres","-Atc",statement).trim()
  const config = { host:temp, port:5432, user:"academy", database:"postgres", ssl:false }
  let store = new Store(config, root)
  let started = false
  let app = createApi(store)
  t.after(async () => {
    await app.close()
    await store.close()
    if (started) pg("stop","-m","fast")
    rmSync(temp,{ recursive:true, force:true })
  })
  run("initdb","-D",data,"-U","academy","--auth-local=trust","--auth-host=reject","--no-locale","-E","UTF8")
  pg("start","-o",`-k ${temp} -h '' -p 5432`)
  started = true
  await Promise.all([store.migrate(), store.migrate()])
  const listen = () => app.listen({host:"127.0.0.1",port:0})
  let base = await listen()
  async function request(owner:string,path:string,status:number,body?:unknown,name?:string) {
    const headers:Record<string,string> = {}
    if (owner) headers.authorization = "Bearer "+owner
    const init:RequestInit = {headers,method:path==="session" ? "DELETE" : body===undefined ? "GET":"POST"}
    if (name) {
      headers["x-filename"] = encodeURIComponent(name)
      headers["content-type"] = "application/octet-stream"
      init.body = Buffer.from(body as Uint8Array)
    } else if (body!==undefined) {
      headers["content-type"] = "application/json"
      init.body = JSON.stringify(body)
    }
    const res = await fetch(base+"/api/"+path,init)
    assert.equal(res.headers.get("cache-control"),"private, no-store")
    const data = Buffer.from(await res.arrayBuffer())
    assert.equal(res.status,status,path+" "+res.status+" "+(res.status>=400 ? data.toString():""))
    return data
  }
  async function post(owner:string,path:string,body:unknown,status=202,name?:string) {
    return JSON.parse((await request(owner,path,status,body,name)).toString())
  }
  const session = async ():Promise<string> => (await post("","sessions",{},201)).token
  const get = async (owner:string,path:string)=>JSON.parse((await request(owner,path,200)).toString())
  const upload = (owner:string,id:"A"|"B"|"C"="A")=>post(owner,"manuscript",fixture(id),201,"test.docx")
  const submit = async (owner:string,body:unknown)=>"revisions/"+(await post(owner,"revisions",body)).id
  const a = await session()
  const b = await session()
  await request(a,"manuscript",400,Buffer.from("invalid"),"bad.docx")
  await request(a,"guides",413,Buffer.alloc(10*1024*1024+1),"large.txt")
  await upload(a)
  await upload(b)
  await request(a,"revisions",400,{})
  const guides:string[] = []
  for (const value of ["12","14"]) {
    guides.push((await post(a,"guides",Buffer.from("Font "+value),201,"źródło"+value+".txt")).id)
  }
  await request(b,"revisions",404,{guides})
  const path = await submit(a,{guides,acceptWarnings:true})
  const crashed = await store.claim()
  assert.ok(crashed)
  sql("UPDATE revisions SET lease_until=now()-interval '1 minute'")
  await Promise.all([workOnce(store,provider),workOnce(store,provider)])
  assert.equal(await store.renew(crashed.lease),false)
  const review = await get(a,path)
  assert.equal(review.state,"NEEDS_REVIEW",JSON.stringify(review.report.error))
  assert.equal(review.attempts,2)
  assert.equal(review.report.pending.length,2)
  const target = review.report.conflicts[0].target
  await request(a,path+"/download",404)
  await request(b,path+"/review",404,{acceptWarnings:true})
  await request(a,path+"/review",400,{guides:[]})
  const adjust = (value:number)=>({acceptWarnings:true,overrides:[{target,feature:"fontSizePt",value}]})
  const heading = review.report.outline.find((item:{text:string})=>item.text==="Wstęp")
  await post(a,path+"/review",{...adjust(13),corrections:[{id:heading.id,role:"heading1"}]})
  await workOnce(store,provider)
  const ready = await get(a,path)
  assert.equal(ready.state,"READY",JSON.stringify(ready.report.error)+" "+ready.report.stage)
  assert.equal(ready.report.operations.length,1)
  assert.equal(ready.report.corrections[0].role,"heading1")
  assert.equal(ready.report.originalHash,sha(fixture("A")))
  assert.notEqual(ready.report.documentHash,ready.report.originalHash)
  for (const [part,key] of [["download","documentHash"],["original-preview","originalPreviewHash"],["preview","previewHash"]] as const) {
    await request(b,path+"/"+part,404)
    const bytes = await request(a,path+"/"+part,200)
    assert.equal(sha(bytes),ready.report[key])
    if (part!=="download") assert.equal(bytes.subarray(0,4).toString(),"%PDF")
  }
  await app.close()
  await store.close()
  pg("restart","-m","fast")
  store = new Store(config,root)
  await store.migrate()
  app = createApi(store)
  base = await listen()
  const child = await submit(a,{parent:ready.id,...adjust(15)})
  await workOnce(store,provider,async ()=>{throw Error("private renderer failure")})
  const failed = await get(a,child)
  assert.equal(failed.state,"FAILED")
  assert.deepEqual(failed.report,{error:"Revision failed",stage:"rendering"})
  await request(a,child+"/download",404)
  await post(a,child+"/retry",{})
  await workOnce(store,provider)
  const revised = await get(a,child)
  assert.equal(revised.state,"READY")
  assert.equal(revised.report.originalHash,ready.report.originalHash)
  assert.notEqual(revised.report.documentHash,ready.report.documentHash)
  assert.equal(sha(await request(a,path+"/download",200)),ready.report.documentHash)
  assert.equal((await get(a,"revisions"))[1].parent_id,ready.id)
  assert.deepEqual(provider.calls,{structure:1,requirements:1})
  const notes = await submit(a,{parent:ready.id,notes:"Font 14",overrides:[]})
  await workOnce(store,provider)
  assert.equal((await get(a,notes)).state,"NEEDS_REVIEW")
  assert.deepEqual(provider.calls,{structure:1,requirements:2})
  const newGuide = (await post(a,"guides",Buffer.from("Font 12"),201,"new.txt")).id
  const replacement = await submit(a,{parent:ready.id,guides:[newGuide],overrides:[],protectedIds:[target]})
  await workOnce(store,provider)
  const protectedReview = await get(a,replacement)
  assert.equal(protectedReview.state,"NEEDS_REVIEW")
  assert.equal(protectedReview.report.skipped[0].reason,"protected")
  assert.equal(protectedReview.report.rules.length,0)
  assert.deepEqual(provider.calls,{structure:1,requirements:3})
  await request(a,"session",204)
  await request(a,path+"/download",404)
  await request(b,"session",204)

  for (const [id,pattern] of [["A",/<w:p>.*?<\/w:p>/],["C",/<w:instrText[^>]*>.*?<\/w:instrText>/],
    ["C",/<w:drawing>.*?<\/w:drawing>/s],["B",/12,50/]] as const) {
    const owner = await session()
    await upload(owner,id)
    const job = await submit(owner,{notes:"Font 12",acceptWarnings:true})
    let injected = false
    await workOnce(store,provider,async (m,bytes,ops)=>{
      const parts = unzipSync(bytes)
      const xml = strFromU8(parts["word/document.xml"]!)
      const changed = xml.replace(pattern,"")
      injected = changed!==xml
      parts["word/document.xml"] = strToU8(changed)
      return prepareRevision(m,zipSync(parts),ops)
    })
    assert.ok(injected)
    assert.equal((await get(owner,job)).state,"FAILED")
    await request(owner,job+"/download",404)
    await request(owner,"session",204)
  }

  for (const action of ["delete","expire"]) {
    for (const state of ["queued","running","ready"]) {
      const owner = await session()
      await upload(owner)
      const job = await submit(owner,{notes:"Font 12",acceptWarnings:true})
      async function revoke() {
        if (action==="delete") await request(owner,"session",204)
        else {
          sql("UPDATE sessions SET expires_at=now()-interval '1 minute'")
          await request(owner,job,404)
          assert.equal(await store.cleanup(),1)
        }
      }
      if (state==="running") {
        await workOnce(store,provider,async (...args)=>{
          const output = await prepareRevision(...args)
          await revoke()
          return output
        })
      } else {
        if (state==="ready") {
          await workOnce(store,provider)
          assert.equal((await get(owner,job)).state,"READY")
        }
        await revoke()
      }
      await request(owner,job+"/download",404)
      assert.equal(await workOnce(store,provider),false)
      for (const table of ["sessions","revisions","analysis_cache","artifacts"])
        assert.equal(sql("SELECT count(*) FROM "+table),"0")
      assert.deepEqual(readdirSync(root),[])
    }
  }

  // Exercise the real launcher, default provider, log policy and background poller.
  const childProcess = spawn(process.execPath,[resolve("packages/server/src/start.ts")],{
    cwd:temp,env:{PATH:process.env.PATH,PORT:"0",
      DATABASE_URL:"postgresql://academy@localhost/postgres?host="+encodeURIComponent(temp)},
  })
  let logs = ""
  childProcess.stdout.on("data",chunk=>{logs+=chunk})
  childProcess.stderr.on("data",chunk=>{logs+=chunk})
  const exited = once(childProcess,"exit")
  try {
    for (let i=0;i<100 && !logs.includes("offline") && childProcess.exitCode===null;i++) await sleep(50)
    const address = logs.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
    assert.ok(address,"Local launcher failed")
    base = address
    const owner = await session()
    await upload(owner)
    const job = await submit(owner,{notes:"Private synthetic note"})
    for (let i=0;i<50 && (await get(owner,job)).state!=="NEEDS_REVIEW";i++) await sleep(100)
    assert.equal((await get(owner,job)).state,"NEEDS_REVIEW")
    await request(owner,"session",204)
    assert.ok(!logs.includes(owner))
  } finally {
    childProcess.kill("SIGTERM")
    assert.equal((await exited)[0],0)
  }
  assert.doesNotMatch(logs,/Analiza|Akademia|Private synthetic note|test\.docx/)
})
