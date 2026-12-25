import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash, randomUUID } from "node:crypto"
import { once } from "node:events"
import { setTimeout as sleep } from "node:timers/promises"
import { spawn } from "node:child_process"
import { readdirSync } from "node:fs"
import { resolve } from "node:path"
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { createApi, workOnce } from "@academy/server"
import { FakeProvider } from "@academy/intelligence"
import { Store } from "@academy/persistence"
import { prepareRevision } from "@academy/preview"
import { fixture, withoutToc } from "./fixtures/docx.ts"
import { temporaryPostgres } from "./fixtures/postgres.ts"
import { payments } from "../packages/server/src/payments.ts"
import { MockPaymentProvider, unlock } from "./fixtures/payment.ts"
import { scriptedProvider } from "./fixtures/provider.ts"

const sha = (bytes:Uint8Array) => createHash("sha256").update(bytes).digest("hex")
const provider = scriptedProvider()

function apiRequests(base:()=>string) {
  async function request(owner:string,path:string,status:number,body?:unknown,name?:string) {
    const headers:Record<string,string> = {}
    if (owner) headers.authorization = "Bearer "+owner
    const init:RequestInit = {headers,method:path==="session" && status===204 ? "DELETE" : body===undefined ? "GET":"POST"}
    if (name) {
      headers["x-filename"] = encodeURIComponent(name)
      headers["content-type"] = "application/octet-stream"
      init.body = Buffer.from(body as Uint8Array)
    } else if (body!==undefined) {
      headers["content-type"] = "application/json"
      init.body = JSON.stringify(body)
    }
    const res = await fetch(base()+"/api/"+path,init)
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
  const upload = (owner:string,id:"A"|"B"|"C"|"AB"="A")=>post(owner,"manuscript",fixture(id),201,"test.docx")
  const submit = async (owner:string,body:object)=>"revisions/"+(await post(owner,"revisions",{requestId:randomUUID(),...body})).id
  return {request,post,session,get,upload,submit}
}

async function checkPreviews(request:ReturnType<typeof apiRequests>["request"], owner:string, path:string,
  report:{pages:number, originalPages:number, previewHash:string, originalPreviewHash:string,
    watermarkedHash:string, originalWatermarkedHash:string}, expectLandscape=false) {
  const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  for (const [part,hash,clean,count] of [
    ["preview",report.watermarkedHash,report.previewHash,report.pages],
    ["original-preview",report.originalWatermarkedHash,report.originalPreviewHash,report.originalPages],
  ] as const) {
    const bytes = await request(owner,path+"/"+part,200)
    assert.equal(sha(bytes),hash)
    assert.notEqual(hash,clean)
    const task = getDocument({data:Uint8Array.from(bytes),verbosity:0})
    try {
      const pdf = await task.promise
      assert.equal(pdf.numPages,count)
      assert.deepEqual(Object.keys(await pdf.getAttachments() ?? {}),[])
      let landscape = false
      for (let n=1;n<=count;n++) {
        const page = await pdf.getPage(n)
        const {width,height} = page.getViewport({scale:1})
        if (width>height) landscape = true
        assert.equal((await page.getTextContent()).items.length,0)
        assert.equal((await page.getAnnotations()).length,0)
        const {fnArray} = await page.getOperatorList()
        assert.equal(fnArray.filter(code=>code===OPS.paintImageXObject).length,1)
        page.cleanup()
      }
      if (expectLandscape) assert.ok(landscape)
    } finally { await task.destroy() }
  }
}

test("P27 locked previews, unchanged retry and no unpaid work or clean fallback",async t=>{
  const {config,root,sql,stop} = temporaryPostgres()
  const store = new Store(config,root,"mock")
  const app = createApi(store)
  t.after(async ()=>{
    await app.close()
    await store.close()
    stop()
  })
  await store.migrate()
  const base = await app.listen({host:"127.0.0.1",port:0})
  const {request,post,session,get,submit,upload} = apiRequests(()=>base)
  const owner = await session()
  const mock = scriptedProvider()
  await upload(owner,"C")
  const job = await submit(owner,{notes:"Font 12"})
  // Corrupt the rasterizer input with a matching digest, past the render hash check.
  await workOnce(store,mock,async (...args)=>{
    const rendered = await prepareRevision(...args)
    const preview = Buffer.from("invalid PDF")
    return {...rendered,preview,previewHash:sha(preview)}
  })
  const failed = await get(owner,job)
  assert.equal(failed.state,"FAILED")
  assert.equal(failed.report.stage,"watermark")
  for (const route of ["download","download-pdf","preview","original-preview"])
    await request(owner,job+"/"+route,404)
  await request(owner,"revisions",409,{requestId:randomUUID(),notes:"Font 14"})
  const initialSettings = sql("SELECT settings FROM revisions")
  await post(owner,job+"/retry",{})
  assert.equal(sql("SELECT settings FROM revisions"),initialSettings)
  await workOnce(store,mock)
  const ready = await get(owner,job)
  assert.equal(ready.state,"READY",ready.report.stage)
  await checkPreviews(request,owner,job,ready.report,true)

  const before = await get(owner,"session")
  assert.equal(before.paid,false)
  assert.equal(before.changeCount,0)
  const calls = {...mock.calls}
  const usage = ()=>sql("SELECT count(*),sum(reserved) FROM usage_steps")
  const baseline = usage()
  async function locked() {
    await request(owner,job+"/download",404)
    await request(owner,job+"/download-pdf",404)
    await request(owner,"revisions",404,{requestId:randomUUID(),currentId:ready.id,notes:"Font 14"})
    await request(owner,"revisions",409,{requestId:randomUUID(),notes:"Font 14"})
    await request(owner,"undo",404,{currentId:ready.id,confirmed:true})
    await request(owner,job+"/retry",404,{})
    assert.equal(await workOnce(store,mock),false)
    assert.deepEqual(await get(owner,"session"),before)
    assert.equal(sql("SELECT count(*) FROM revisions"),"1")
    assert.equal(usage(),baseline)
    assert.deepEqual(mock.calls,calls)
  }
  await locked()
  const payment = new MockPaymentProvider()
  const service = payments(store,payment,{PLN:1234})
  const order = await service.reserve(owner,"PLN")
  for (const status of ["pending","cancelled","failed","refunded"] as const) {
    payment.set(order,{status})
    await service.reconcile(order.id)
    await locked()
  }

  sql("UPDATE revisions SET watermarked_id=NULL, original_watermarked_id=NULL")
  await request(owner,job+"/preview",404)
  await request(owner,job+"/original-preview",404)
  await request(owner,"session",204)
  assert.deepEqual(readdirSync(root),[])
})

test("P13a native API and worker", async t=>{
  const {temp,root,config,sql,pg,stop} = temporaryPostgres()
  let store = new Store(config,root,"mock")
  let app = createApi(store)
  t.after(async () => {
    await app.close()
    await store.close()
    stop()
  })
  await Promise.all([store.migrate(), store.migrate()])
  const listen = () => app.listen({host:"127.0.0.1",port:0})
  let base = await listen()
  const {request,post,session,get,upload,submit} = apiRequests(()=>base)
  const a = await session()
  const b = await session()
  await request(a,"manuscript",400,Buffer.from("invalid"),"bad.docx")
  await request(a,"guides",413,Buffer.alloc(10*1024*1024+1),"large.txt")
  await upload(a,"AB")
  await upload(b)
  await request(a,"revisions",400,{})
  const guides:string[] = []
  for (const value of ["12","14"]) {
    guides.push((await post(a,"guides",Buffer.from("Font "+value),201,"źródło"+value+".txt")).id)
  }
  await request(b,"revisions",404,{guides,requestId:randomUUID()})
  await request(a,"revisions",400,{guides,requestId:randomUUID(),acceptWarnings:true})
  const path = await submit(a,{guides})
  const crashed = await store.claim()
  assert.ok(crashed)
  sql("UPDATE revisions SET lease_until=now()-interval '1 minute'")
  await Promise.all([workOnce(store,provider),workOnce(store,provider)])
  assert.equal(await store.renew(crashed.lease),false)
  const ready = await get(a,path)
  assert.equal(ready.state,"READY",JSON.stringify(ready.report.error)+" "+ready.report.stage)
  assert.equal(ready.attempts,2)
  assert.equal(ready.report.decisions[0].candidates.length,2)
  assert.equal(ready.report.rules[0].value,14)
  assert.equal(ready.report.guides[1].filename,"źródło14.txt")
  assert.equal(ready.report.originalHash,sha(fixture("AB")))
  assert.notEqual(ready.report.documentHash,ready.report.originalHash)
  assert.equal(ready.report.comparison.items.length,1)
  assert.equal(ready.report.comparison.unverified,0)
  const [sizeChange] = ready.report.comparison.items[0].changes
  assert.deepEqual([sizeChange.before,sizeChange.after,sizeChange.source.sourceId],["11 pt","14 pt",guides[1]])
  const status = ()=>get(a,"session")
  const {expiresAt} = await status()
  assert.ok(Math.abs(Date.parse(expiresAt)-Date.now()-14*86400000)<120000)
  assert.deepEqual(await status(),{paid:false,expiresAt,filename:"test.docx",currentId:ready.id,jobId:null,changeCount:0,canUndo:false})
  await request(a,path+"/review",404,{})
  await request(a,"revisions",404)
  await checkPreviews(request,a,path,ready.report)
  await unlock(store,a)
  await request(a,"undo",409,{currentId:ready.id,confirmed:true})
  assert.equal(ready.parent_id,undefined)
  const structure = provider.calls.structure
  for (const [part,key] of [["download","documentHash"],["download-pdf","previewHash"],["original-preview","originalWatermarkedHash"],["preview","watermarkedHash"]] as const) {
    await request(b,path+"/"+part,404)
    const bytes = await request(a,path+"/"+part,200)
    assert.equal(sha(bytes),ready.report[key])
    if (part!=="download") assert.equal(bytes.subarray(0,4).toString(),"%PDF")
  }
  const update = {requestId:randomUUID(),currentId:ready.id,notes:"Font 12\nminimal borders"}
  const child = await submit(a,update)
  assert.equal(await submit(a,update),child)
  await request(a,"revisions",409,{...update,requestId:randomUUID()})
  await workOnce(store,provider,async ()=>{throw Error("private renderer failure")})
  const failed = await get(a,child)
  assert.equal(failed.state,"FAILED")
  assert.deepEqual(failed.report,{error:"Revision failed",stage:"rendering"})
  assert.equal((await status()).changeCount,0)
  assert.equal(sha(await request(a,path+"/download",200)),ready.report.documentHash)
  assert.deepEqual((await get(a,path)).report.comparison,ready.report.comparison)
  await request(a,child+"/download",404)
  // Simulate loss of paid access while a failed child is still retriable.
  sql("UPDATE payment_orders SET state='review' WHERE state='paid'")
  await request(a,child+"/retry",404,{})
  await request(a,"revisions",404,update)
  assert.deepEqual(await get(a,child),failed)
  assert.equal(await workOnce(store,provider),false)
  sql("UPDATE payment_orders SET state='paid' WHERE state='review'")
  await post(a,child+"/retry",{})
  const lost = (await store.claim())!
  sql("UPDATE revisions SET lease_until=now()-interval '1 minute' WHERE lease IS NOT NULL")
  await Promise.all([workOnce(store,provider),workOnce(store,provider)])
  const late = Buffer.from("late")
  await assert.rejects(store.publish(lost.lease,late,late,{watermarked:late,originalWatermarked:late,report:{}}))
  const revised = await get(a,child)
  assert.equal(revised.state,"READY",JSON.stringify(revised.report.stage))
  assert.deepEqual(revised.report.comparison.items.map((item:{category:string})=>item.category),
    ["paragraph","table","table"])
  assert.equal(revised.report.comparison.items[0].changes[0].after,"12 pt")
  assert.equal(revised.report.originalHash,ready.report.originalHash)
  assert.notEqual(revised.report.documentHash,ready.report.documentHash)
  assert.equal(await submit(a,update),child)
  await request(a,"revisions",409,{...update,notes:"Font 14"})
  assert.equal((await status()).changeCount,1)
  await request(a,path+"/download",404)
  const size = (r:typeof revised)=>r.report.rules.find((x:{feature:string})=>x.feature==="fontSizePt").value
  const borders = (r:typeof revised)=>r.report.rules.filter((x:{feature:string})=>x.feature==="tableBorders")
  assert.equal(size(revised),12)
  assert.ok(borders(revised).length)
  const second = await submit(a,{currentId:revised.id,notes:"Font 14"})
  await workOnce(store,provider)
  const changed = await get(a,second)
  assert.equal(size(changed),14)
  assert.equal(changed.report.comparison.items[0].changes[0].before,"11 pt")
  assert.equal(changed.report.comparison.items[0].changes[0].after,"14 pt")
  assert.deepEqual(borders(changed),borders(revised))
  const undo = {currentId:changed.id,confirmed:true}
  await request(a,"undo",400,{...undo,confirmed:false})
  await request(b,"undo",404,undo)
  sql("UPDATE payment_orders SET state='review' WHERE state='paid'")
  await request(a,"undo",404,undo)
  await request(a,second+"/download",404)
  await request(a,second+"/download-pdf",404)
  assert.equal((await status()).currentId,changed.id)
  sql("UPDATE payment_orders SET state='paid' WHERE state='review'")
  await request(a,"undo",409,{...undo,currentId:revised.id})
  assert.equal((await status()).currentId,changed.id)
  await post(a,"undo",undo,200)
  await request(a,"undo",409,undo)
  await request(a,second,404)
  await request(a,second+"/preview",404)
  await request(a,second+"/download",404)
  await request(a,second+"/download-pdf",404)
  await app.close()
  await store.close()
  pg("restart","-m","fast")
  store = new Store(config,root,"mock")
  await store.migrate()
  app = createApi(store)
  base = await listen()
  assert.deepEqual(await status(),{paid:true,expiresAt,filename:"test.docx",currentId:revised.id,jobId:null,changeCount:2,canUndo:true})
  assert.equal(sha(await request(a,child+"/download",200)),revised.report.documentHash)
  assert.deepEqual((await get(a,child)).report.comparison,revised.report.comparison)
  const third = await submit(a,{currentId:revised.id,notes:"italic captions"})
  await workOnce(store,provider)
  const caption = await get(a,third)
  assert.equal(size(caption),12)
  assert.deepEqual(borders(caption),borders(revised))
  assert.ok(caption.report.rules.some((x:{feature:string})=>x.feature==="italic"))
  assert.equal((await status()).changeCount,3)
  assert.deepEqual(provider.calls,{structure,requirements:4})
  assert.equal(provider.resolutionCalls,1)
  const unsupported = await submit(a,{currentId:caption.id,notes:"Rewrite this document"})
  await request(a,"undo",409,{currentId:caption.id,confirmed:true})
  await workOnce(store,new FakeProvider())
  assert.equal((await get(a,unsupported)).report.error,"No applicable changes")
  assert.equal((await status()).currentId,caption.id)
  for (const currentId of [caption.id,revised.id]) await post(a,"undo",{currentId,confirmed:true},200)
  assert.deepEqual(await status(),{paid:true,expiresAt,filename:"test.docx",currentId:ready.id,jobId:null,changeCount:3,canUndo:false})
  await request(a,unsupported+"/retry",404,{})
  await request(a,"revisions",409,update)
  sql("UPDATE sessions SET change_count=9 WHERE current_id IS NOT NULL")
  const last = {...update,requestId:randomUUID()}
  const tenth = await submit(a,last)
  await workOnce(store,provider)
  assert.equal((await status()).changeCount,10)
  assert.equal(await submit(a,last),tenth)
  const currentId = (await status()).currentId
  await request(a,"revisions",409,{...last,requestId:randomUUID(),currentId})
  await post(a,"undo",{currentId,confirmed:true},200)
  await request(a,"revisions",409,{...last,requestId:randomUUID()})
  await request(a,"session",204)
  await request(a,path+"/download",404)
  await request(b,"revisions",400,{requestId:randomUUID(),preset:"unverified"})
  const guideId = (await post(b,"guides",Buffer.from("Font 14"),201,"override.txt")).id
  const baseRequest = {requestId:randomUUID(),guides:[guideId],preset:"apa7"}
  const selected = await submit(b,baseRequest)
  await request(b,"revisions",409,{...baseRequest,preset:"apa7-pl"})
  await workOnce(store,provider)
  const baseResult = await get(b,selected)
  assert.equal(baseResult.report.standard.id,"apa7")
  assert.equal(baseResult.report.rules.filter((r:{feature:string})=>r.feature.startsWith("margin")).length,4)
  const sectionSize = (result:typeof ready,section:string)=>result.report.rules.find((r:{feature:string,target:string})=>
    r.feature==="fontSizePt" && result.report.assignments.some((a:{id:string,role:string})=>a.id===r.target && a.role===section))
  assert.equal(sectionSize(baseResult,"introduction").value,14)
  assert.equal(sectionSize(baseResult,"introduction").source.kind,"guide")
  assert.equal(sectionSize(baseResult,"abstract").value,12)
  assert.equal(sectionSize(baseResult,"abstract").source.kind,"preset")
  await checkPreviews(request,b,selected,baseResult.report)
  await unlock(store,b)
  const corrected = await submit(b,{currentId:baseResult.id,notes:"Font 12"})
  await workOnce(store,provider)
  const correction = await get(b,corrected)
  assert.equal(sectionSize(correction,"introduction").value,12)
  assert.equal(sectionSize(correction,"introduction").source.kind,"note")
  assert.equal(correction.report.standard.id,"apa7")
  const switched = await submit(b,{currentId:correction.id,notes:"Use MLA instead of APA"})
  await workOnce(store,new FakeProvider(()=>({warnings:[],proposals:[
    {id:"s1",target:"prose",feature:"alignment",value:"left",inferred:true},
  ]})))
  const mla = await get(b,switched)
  assert.equal(mla.state,"READY")
  assert.equal(mla.report.standard,undefined)
  assert.equal(sectionSize(mla,"introduction").source.kind,"note")
  assert.equal(sectionSize(mla,"abstract"),undefined)
  const removed = await submit(b,{currentId:mla.id,notes:"Restore original prose font sizes"})
  await workOnce(store,new FakeProvider(()=>({warnings:[],proposals:[],
    removals:[{id:"s1",target:"prose",feature:"fontSizePt"}]})))
  const restored = await get(b,removed)
  assert.equal(restored.state,"READY")
  assert.ok(restored.report.rules.length)
  assert.ok(restored.report.rules.every((r:{source:{sourceId:string}})=>r.source.sourceId==="inferred"))
  const cleared = await submit(b,{currentId:restored.id,notes:"Remove the style"})
  await workOnce(store,new FakeProvider(()=>({warnings:[],proposals:[],clearStandard:["s1"]})))
  const original = await get(b,cleared)
  assert.equal(original.state,"READY")
  assert.deepEqual(original.report.rules,[])
  assert.equal(sha(await request(b,cleared+"/download",200)),baseResult.report.originalHash)
  // Replay the parsed Polish requests against a single shared title/body section.
  let current = original.id
  for (const [notes,feature,value] of [
    ["zrob lewy marginez 3.5","marginLeftMm",35],["prawy marginez 4cm","marginRightMm",40],
  ] as const) {
    const job = await submit(b,{currentId:current,notes})
    await workOnce(store,new FakeProvider(()=>({warnings:[],proposals:[{id:"s1",target:"section",feature,value}]})))
    const result = await get(b,job)
    assert.equal(result.state,"READY")
    const xml = strFromU8(unzipSync(await request(b,job+"/download",200))["word/document.xml"]!)
    assert.match(xml,/<w:pgMar [^>]*w:left="1984"/)
    if (feature==="marginRightMm") assert.match(xml,/<w:pgMar [^>]*w:right="2268"/)
    current = result.id
  }
  await request(b,"session",204)

  for (const [id,pattern] of [["A",/<w:p>.*?<\/w:p>/],["C",/<w:instrText[^>]*>.*?<\/w:instrText>/],
    ["C",/<w:drawing>.*?<\/w:drawing>/s],["B",/12,50/]] as const) {
    const owner = await session()
    await upload(owner,id)
    const job = await submit(owner,{notes:"Font 12"})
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
      const job = await submit(owner,{notes:"Font 12"})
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
    for (let i=0;i<200 && (await get(owner,job)).state!=="READY";i++) await sleep(100)
    assert.equal((await get(owner,job)).state,"READY")
    await request(owner,"session",204)
    assert.ok(!logs.includes(owner))
  } finally {
    childProcess.kill("SIGTERM")
    assert.equal((await exited)[0],0)
  }
  assert.doesNotMatch(logs,/Analiza|Akademia|Private synthetic note|test\.docx/)
})

test("P19 publish one editable contents field on request and restore the pair on Undo",async t=>{
  const {root,config,stop} = temporaryPostgres()
  const store = new Store(config,root,"mock")
  const app = createApi(store)
  t.after(async ()=>{
    await app.close()
    await store.close()
    stop()
  })
  await store.migrate()
  const base = await app.listen({host:"127.0.0.1",port:0})
  const {request,post,session,get,submit} = apiRequests(()=>base)
  const {getDocument} = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const original = withoutToc()
  const mock = scriptedProvider()
  async function check(owner:string,path:string,source?:"note"|"guide") {
    const {state,report,id} = await get(owner,path)
    assert.equal(state,"READY",report.stage)
    assert.equal(report.originalHash,sha(original))
    const doc = await request(owner,path+"/download",200)
    const preview = await request(owner,path+"/download-pdf",200)
    assert.equal(sha(doc),report.documentHash)
    assert.equal(sha(preview),report.previewHash)
    const xml = strFromU8(unzipSync(doc)["word/document.xml"]!)
    assert.equal(xml.match(/\bTOC\b/g)?.length ?? 0,source ? 1 : 0)
    assert.equal(report.documentWarnings.some((w:{reason:string})=>w.reason==="toc-refresh-required"),!!source)
    if (source) {
      assert.match(xml,/TOC\s+\\o\s+"1-3"/)
      const rule = report.rules.find((r:{feature:string})=>r.feature==="insertToc")
      assert.equal(rule.source.kind,source)
      assert.equal(report.comparison.checks.find((c:{ruleId:string})=>c.ruleId===rule.ruleId).status,"changed")
    }

    // Independently locate each heading in the body and compare both caches.
    const task = getDocument({data:Uint8Array.from(preview),verbosity:0})
    try {
      const pdf = await task.promise
      const pages:string[] = []
      for (let n=1;n<=pdf.numPages;n++) {
        const content = await (await pdf.getPage(n)).getTextContent()
        pages.push(content.items.map(item=>"str" in item ? item.str : "").join("").replace(/[\s.]/g,""))
      }
      assert.equal(pages[0],"PróbaAAkademiaBadawcza")
      const cachedText = xml.replace(/<[^>]+>/g,"")
      for (const heading of ["Streszczenie","Wstęp","Bibliografia"]) {
        const bodyPage = pages.map(page=>page.includes(heading)).lastIndexOf(true)+1
        assert.ok(bodyPage>1)
        assert.equal(pages.join("").split(heading).length-1,source ? 2 : 1)
        if (source) {
          assert.ok(pages.some(page=>page.includes(heading+bodyPage)))
          assert.ok(cachedText.includes(heading+bodyPage))
        }
      }
    } finally { await task.destroy() }
    return {id,document:sha(doc),preview:sha(preview)}
  }

  for (const source of ["note","guide"] as const) {
    const owner = await session()
    await post(owner,"manuscript",original,201,"thesis.docx")
    const input = source==="note" ? {notes:"Dodaj spis treści"} :
      {guides:[(await post(owner,"guides",Buffer.from("A table of contents is required."),201,"guide.txt")).id]}
    const job = await submit(owner,input)
    await workOnce(store,mock)
    await unlock(store,owner)
    const initial = await check(owner,job,source)
    if (source==="note") {
      const next = await submit(owner,{currentId:initial.id,notes:"Font 14"})
      await workOnce(store,mock)
      const adjusted = await check(owner,next,source)
      assert.notEqual(adjusted.document,initial.document)
      await post(owner,"undo",{currentId:adjusted.id,confirmed:true},200)
      assert.deepEqual(await check(owner,job,source),initial)
    }
    await request(owner,"session",204)
  }

  const owner = await session()
  await post(owner,"manuscript",original,201,"thesis.docx")
  const job = await submit(owner,{notes:"Font 12"})
  await workOnce(store,mock)
  await unlock(store,owner)
  await check(owner,job)
  await request(owner,"session",204)
})
