import { test } from "vitest"
import { results, type Report } from "../apps/web/Summary.tsx"
import type { Rule } from "@academy/core"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { DOMParser } from "@xmldom/xmldom"
import { createApi, workOnce } from "@academy/server"
import { policyFor } from "../packages/server/src/pricing.ts"
import { openAIProvider } from "@academy/intelligence"
import { Store } from "@academy/persistence"
import { fixture } from "./fixtures/docx.ts"
import { temporaryPostgres } from "./fixtures/postgres.ts"

function syntheticPaper() {
  const files = unzipSync(fixture("B"))
  const paragraph = (style:string,size:number,text:string) =>
    `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:rPr><w:sz w:val="${size}"/></w:rPr><w:t>${text}</w:t></w:r></w:p>`
  const body = [
    paragraph("Title",40,"Field observations"),
    '<w:p><w:r><w:br w:type="page"/></w:r></w:p>',
    paragraph("Heading1",32,"1. Methods"),
    paragraph("Normal",22,"We counted birds at three sites over two weeks."),
    paragraph("Heading1",34,"2. Results"),
    paragraph("Normal",20,"The northern site had the largest population."),
    "<w:sectPr/>",
  ].join("")
  files["word/document.xml"] = strToU8(strFromU8(files["word/document.xml"]!)
    .replace(/<w:body>.*<\/w:body>/s,"<w:body>"+body+"</w:body>"))
  return zipSync(files)
}

type LiveReport = Report & { standard?:{id:string}, templates:Rule[], inferred:Rule[] }

const live = test.skipIf(process.env.ACADEMY_LIVE_P16 !== "1")
for (const guide of [false,true]) live(guide ? "MLA guide" : "APA note",{timeout:300_000},async t=>{
  assert.equal(process.env.ACADEMY_PROVIDER,"openai")
  const model = process.env.OPENAI_MODEL!
  const provider = openAIProvider({model,apiKey:process.env.OPENAI_API_KEY!})
  const policy = policyFor(model,process.env)
  const db = temporaryPostgres()
  const store = new Store(db.config,db.root)
  const app = createApi(store,"openai")
  t.onTestFinished(async()=>{ await app.close(); await store.close(); db.stop() })
  await store.migrate()
  const token = (await app.inject({method:"POST",url:"/api/sessions",payload:{}})).json().token
  const headers = {authorization:"Bearer "+token}
  async function upload(path:string,name:string,data:Uint8Array) {
    const response = await app.inject({method:"POST",url:"/api/"+path,payload:Buffer.from(data),
      headers:{...headers,"content-type":"application/octet-stream","x-filename":name}})
    assert.equal(response.statusCode,201)
    return response.json().id
  }
  const original = syntheticPaper()
  await upload("manuscript","paper.docx",original)
  const guides = guide ? [await upload("guides","guide.txt",strToU8("Use MLA formatting."))] : []
  let currentId:string|undefined
  async function revise(notes:string) {
    const submitted = await app.inject({method:"POST",url:"/api/revisions",headers,
      payload:{requestId:randomUUID(),notes,...(currentId ? {currentId} : {guides})}})
    assert.equal(submitted.statusCode,202)
    currentId = submitted.json().id
    const url = "/api/revisions/"+currentId
    await workOnce(store,provider,undefined,policy)
    const {state,report} = (await app.inject({url,headers})).json()
    assert.equal(state,"READY",report.stage+" "+report.error)
    const download = await app.inject({url:url+"/download",headers})
    assert.equal(download.statusCode,200)
    const xml = strFromU8(unzipSync(download.rawPayload)["word/document.xml"]!)
    const doc = new DOMParser().parseFromString(xml,"application/xml")
    const paragraphs = Array.from(doc.getElementsByTagName("w:p"))
    const values = (tag:string)=>paragraphs.map(p=>p.getElementsByTagName("w:"+tag)[0]?.getAttribute("w:val"))
    const sizes = values("sz"), alignment = values("jc")
    assert.equal(sizes[0],"40")
    assert.equal(alignment[0],undefined)
    const parsed:LiveReport = report
    const notice = results(parsed).notices.some(text=>text.includes("style guide"))
    const sources = [...new Set(parsed.rules.filter(r=>r.source.kind==="preset").map(r=>r.source.sourceId))]
    console.log(model,notes,"defaults",sources,"warnings",parsed.warnings.map(w=>w.reason))
    return {report:parsed,notice,sources,headings:[sizes[2],sizes[4]],prose:[sizes[3],sizes[5]],
      alignment:[alignment[3],alignment[5]],bytes:download.rawPayload}
  }

  const initial = await revise(guide ? "justified text, headers 14pt" : "use APA7 formatting, justified text, headers 14pt")
  const explicit = initial.report.templates.filter(r=>r.source.kind==="note")
  assert.ok(explicit.some(r=>r.target==="headings" && r.feature==="fontSizePt" && r.value===14))
  assert.ok(explicit.some(r=>r.target==="prose" && r.feature==="alignment" && r.value==="justify"))
  assert.deepEqual(initial.headings,["28","28"])
  assert.deepEqual(initial.alignment,["both","both"])
  if (!guide) {
    assert.equal(initial.report.standard?.id,"apa7")
    assert.deepEqual(initial.prose,["24","24"])
    assert.equal(initial.notice,false)
  }
  const mla = guide ? initial : await revise("use MLA instead of APA")
  assert.equal(mla.report.standard,undefined)
  assert.deepEqual(mla.sources,["inferred"])
  assert.ok(mla.notice)
  assert.ok(mla.report.inferred.length)
  assert.ok(mla.report.inferred.every(r=>guide ? r.source.sourceId===guides[0] : r.source.kind==="note"))
  assert.deepEqual(mla.headings,["28","28"])
  assert.deepEqual(mla.alignment,["both","both"])
  const restored = await revise("Restore the original heading font sizes")
  assert.deepEqual(restored.headings,["32","34"])
  assert.deepEqual(restored.alignment,["both","both"])
  assert.ok(restored.notice)

  const apa = await revise("Switch back to APA 7")
  assert.equal(apa.report.standard?.id,"apa7")
  assert.deepEqual(apa.sources,["apa7"])
  assert.equal(apa.notice,false)
  assert.deepEqual(apa.prose,["24","24"])
  assert.deepEqual(apa.alignment,["both","both"])
  const prose = await revise("Restore original prose font sizes")
  assert.deepEqual(prose.prose,["22","20"])
  assert.deepEqual(prose.headings,["24","24"])
  const cleared = await revise("Remove the style")
  assert.equal(cleared.report.standard,undefined)
  assert.deepEqual(cleared.sources,[])
  assert.deepEqual(cleared.alignment,["both","both"])
  const final = await revise("Restore original prose alignment")
  assert.equal(final.report.rules.length,0)
  assert.ok(final.bytes.equals(original))
})
