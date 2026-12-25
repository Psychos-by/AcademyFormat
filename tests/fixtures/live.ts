import { unlock } from "./payment.ts"
import type { TestContext } from "vitest"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { strFromU8, unzipSync } from "fflate"
import { DOMParser } from "@xmldom/xmldom"
import { createApi, workOnce } from "@academy/server"
import { policyFor } from "../../packages/server/src/pricing.ts"
import { openAIProvider, type AnalysisProvider } from "@academy/intelligence"
import { Store } from "@academy/persistence"
import { temporaryPostgres } from "./postgres.ts"

export async function livePaper(t:TestContext, original:Uint8Array, guide?:Uint8Array) {
  assert.equal(process.env.ACADEMY_PROVIDER,"openai")
  const model = process.env.OPENAI_MODEL!
  const remote = openAIProvider({model,apiKey:process.env.OPENAI_API_KEY!})
  const chunks:string[][] = []
  const provider:AnalysisProvider = {
    version:remote.version,model,
    analyze(request,meter) {
      if (request.task==="structure") chunks.push(request.blocks.map(b=>b.id))
      return remote.analyze(request,meter)
    },
  }
  const policy = policyFor(model,process.env)
  const db = temporaryPostgres()
  const store = new Store(db.config,db.root,"mock")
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
  await upload("manuscript","paper.docx",original)
  const guides = guide ? [await upload("guides","guide.txt",guide)] : []
  let currentId:string|undefined
  async function revise(notes:string,preset?:string) {
    const submitted = await app.inject({method:"POST",url:"/api/revisions",headers,
      payload:{requestId:randomUUID(),notes,...(currentId ? {currentId} : {guides,preset})}})
    assert.equal(submitted.statusCode,202)
    currentId = submitted.json().id
    const url = "/api/revisions/"+currentId
    await workOnce(store,provider,undefined,policy)
    const {state,report} = (await app.inject({url,headers})).json()
    assert.equal(state,"READY",report.stage+" "+report.error)
    if (!(await store.status(token)).paid) await unlock(store,token)
    const download = await app.inject({url:url+"/download",headers})
    assert.equal(download.statusCode,200)
    const xml = strFromU8(unzipSync(download.rawPayload)["word/document.xml"]!)
    const doc = new DOMParser().parseFromString(xml,"application/xml")
    const paragraphs = Array.from(doc.getElementsByTagName("w:p"))
    return {report,paragraphs,bytes:download.rawPayload}
  }
  return {revise,guides,chunks,model}
}
