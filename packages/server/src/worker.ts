import { meteredAnalysis } from "./meter.ts"
import { policyFor } from "./pricing.ts"
import { createHash } from "node:crypto"
import { plan } from "@academy/core"
import { docxCapabilities, openManuscript } from "@academy/docx"
import { extractGuides } from "@academy/instructions"
import { AnalysisFailure, AnalysisSession, type AnalysisProvider } from "@academy/intelligence"
import type { Store } from "@academy/persistence"
import { prepareRevision, protectPreviews } from "@academy/preview"

const digest = (data:Uint8Array | string) => createHash("sha256").update(data).digest("hex")

export async function workOnce(store:Store, provider:AnalysisProvider, render = prepareRevision,
  policy = policyFor(provider.model)) {
  const job = await store.claim()
  if (!job) return false
  const {lease,settings} = job
  const pending = new Map<string,unknown>()
  let stage = "inputs"
  let finish:Awaited<ReturnType<Store["beginStep"]>>|undefined
  async function advance(next:string) {
    await finish?.(true)
    finish = undefined
    stage = next
    if (stage!=="analysis") finish = await store.beginStep(lease,{step:stage,kind:"local"})
  }
  let active = true
  const heartbeat = setInterval(async () => {
    if (active && !await store.renew(lease).catch(()=>false)) active = false
  },15_000).unref()
  let session:AnalysisSession | undefined
  try {
    await advance("inputs")
    const req = settings.request
    if (!req) throw Error("Missing request")
    const {original,guides,prior} = await store.inputs(lease)
    const manuscript = await openManuscript(original)
    const {documentId,details,blocks} = manuscript
    const extracted = await extractGuides(settings.guides.map((sourceId,i)=>({
      sourceId,filename:req.filenames[i]!,bytes:guides[i]!,
    })))
    const requirements = extracted.flatMap(guide=>{
      if (!guide.ok) throw Error("Unreadable guide")
      return guide.blocks
    })
    const notes = req.notes.split(/\r\n?|\n/).flatMap((text,i)=>text.trim()
      ? [{text,source:{kind:"note",sourceId:digest(job.id),line:i+1}}] : [])
    await advance("analysis")
    if (prior?.assignments) {
      const reused = await store.beginStep(lease,{step:"structure",kind:"cache"})
      await reused(true)
    }
    session = new AnalysisSession({
      version:provider.version,
      async analyze(input) {
        const scope = input.task === "structure" ? documentId : [job.id,settings.guides,req.notes]
        const key = digest(JSON.stringify(["analysis-v4",provider.version,scope,input]))
        const cached = await store.getCache(lease,key)
        if (cached !== undefined) {
          const hit = await store.beginStep(lease,{step:input.task,kind:"cache"})
          await hit(true)
          return cached
        }
        const response = await meteredAnalysis(store,lease,provider,input,policy)
        pending.set(key,response)
        return response
      },
    })
    const analysis = await session.analyze({preset:req.preset,documentId,details,blocks,requirements:[...requirements,...notes],
      prior:prior?.rules,previousRoles:prior?.assignments})
    // Never persist an incomplete or invalid provider response.
    for (const [key,response] of pending) await store.setCache(lease,key,response)
    const report = {...analysis,standard:analysis.replaceStandard ? analysis.standard : prior?.standard,provider:provider.version,adapter:"docx-v1",originalHash:digest(original),
      documentWarnings:manuscript.warnings,
      guides:prior?.guides ?? settings.guides.map((sourceId,i)=>({sourceId,filename:req.filenames[i]})),
      guideWarnings:prior?.guideWarnings ?? extracted.map(g=>g.ok ? g.warnings : []),
      unknown:analysis.assignments.filter(a=>a.role==="unknown").map(a=>a.id),
      outline:blocks.map((b,i)=>({...details[i],...b,text:details[i]!.text?.slice(0,128)}))}
    if (prior && !analysis.applied) {
      await store.fail(lease,false,{...report,error:"No applicable changes",stage})
      return true
    }
    await advance("planning")
    const operations = plan({schemaVersion:1,documentId,blocks,assignments:analysis.assignments,
      titleStatus:analysis.titleStatus,rules:analysis.rules,conflicts:analysis.conflicts,capabilities:docxCapabilities})
    await advance("formatting")
    await store.progress(lease,"FORMATTING",report)
    const candidate = await manuscript.revise(operations)
    await advance("validation")
    await store.progress(lease,"VALIDATING",report)
    const comparison = await manuscript.compare(candidate,operations,analysis.assignments)
    const reason = await manuscript.tocWarning(candidate,operations)
    if (reason && !report.documentWarnings.some(w=>w.reason===reason))
      report.documentWarnings.push({target:documentId,reason})
    let expected = digest(candidate)
    await advance("rendering")
    await store.progress(lease,"RENDERING",report)
    const output = await render(manuscript,candidate,operations)
    if (!active || !await store.renew(lease)) throw Error("Unavailable")
    const before = expected===report.originalHash ? output : await render(manuscript,original,[])
    const {document,preview,...metadata} = output
    if (reason==="toc-refresh-required" && digest(document)!==expected)
      expected = digest(await manuscript.validate(document,operations))
    if (digest(document)!==expected || metadata.documentHash!==expected || digest(preview)!==metadata.previewHash ||
        digest(before.document)!==report.originalHash || before.documentHash!==report.originalHash ||
        digest(before.preview)!==before.previewHash) throw Error("Artifact mismatch")
    await advance("watermark")
    const pair = await protectPreviews(output,before,async ()=>active && await store.renew(lease))
    await advance("publication")
    if (!active) throw Error("Unavailable")
    await store.publish(lease,document,preview,{...pair,
      report:{...report,operations,comparison,...metadata,...pair.report}})
    // Publication settles its step atomically with the READY state.
  } catch (error) {
    await finish?.(false)
    await store.fail(lease,false,error instanceof AnalysisFailure
      ? {error:error.description,stage} : {error:"Revision failed",stage})
  } finally {
    active = false
    clearInterval(heartbeat)
    session?.dispose()
  }
  return true
}
