import { createHash } from "node:crypto"
import { plan } from "@academy/core"
import { docxCapabilities, openManuscript } from "@academy/docx"
import { extractGuides } from "@academy/instructions"
import { AnalysisSession, type AnalysisProvider } from "@academy/intelligence"
import type { Store } from "@academy/persistence"
import { prepareRevision } from "@academy/preview"

const digest = (data:Uint8Array | string) => createHash("sha256").update(data).digest("hex")

export async function workOnce(store:Store, provider:AnalysisProvider, render = prepareRevision) {
  const job = await store.claim()
  if (!job) return false
  const {lease,settings} = job
  const pending = new Map<string,unknown>()
  let stage = "inputs"
  let active = true
  const heartbeat = setInterval(async () => {
    if (active && !await store.renew(lease).catch(()=>false)) active = false
  },15_000).unref()
  let session:AnalysisSession | undefined
  try {
    const req = settings.request
    if (!req) throw Error("Missing request")
    const {original,guides} = await store.inputs(lease)
    const manuscript = await openManuscript(original,req.confirmedHeaders)
    const {documentId,details} = manuscript
    const locked = new Set(req.protectedIds)
    const ids = new Set(manuscript.blocks.map(b=>b.id))
    if (req.protectedIds.some(id=>!ids.has(id))) throw Error("Invalid protection")
    // Inventory is pre-order. Word section boundaries come after their contents.
    const blocks = manuscript.blocks.map((block,i)=>{
      const parent = details[i]!.parentId
      if ((parent && locked.has(parent)) || (block.sectionId && locked.has(block.sectionId))) locked.add(block.id)
      return {...block,protected:block.protected || locked.has(block.id)}
    })
    const extracted = await extractGuides(settings.guides.map((sourceId,i)=>({
      sourceId,filename:req.filenames[i]!,bytes:guides[i]!,
    })))
    const requirements = extracted.flatMap(guide=>{
      if (!guide.ok) throw Error("Unreadable guide")
      return guide.blocks
    })
    const notes = req.notes.split(/\r\n?|\n/).flatMap((text,i)=>text.trim()
      ? [{text,source:{kind:"note",sourceId:"notes",line:i+1}}] : [])
    stage = "analysis"
    session = new AnalysisSession({
      version:provider.version,
      async analyze(input) {
        const scope = input.task === "structure" ? documentId : [settings.guides,req.notes,req.preset]
        const key = digest(JSON.stringify(["analysis-v2",provider.version,scope,input]))
        const cached = await store.getCache(lease,key)
        if (cached !== undefined) return cached
        const response = await provider.analyze(input)
        pending.set(key,response)
        return response
      },
    })
    const analysis = await session.analyze({documentId,details,blocks,requirements:[...requirements,...notes],
      preset:req.preset,corrections:req.corrections,overrides:req.overrides})
    // Never persist an incomplete or invalid provider response.
    for (const [key,response] of pending) await store.setCache(lease,key,response)
    const report = {...analysis,provider:provider.version,adapter:"docx-v1",originalHash:digest(original),
      documentWarnings:manuscript.warnings,guideWarnings:extracted.map(g=>g.ok ? g.warnings : []),
      outline:blocks.map((b,i)=>({...details[i],...b,text:details[i]!.text?.slice(0,128)}))}
    const uncertain = analysis.assignments.some((a,i)=>a.role==="unknown" && !blocks[i]!.protected)
    if (analysis.conflicts.length || (!req.acceptWarnings && (uncertain || analysis.warnings.length ||
        analysis.skipped.length || analysis.unmatched.length || analysis.unsupported.length ||
        manuscript.warnings.length || report.guideWarnings.some(w=>w.length)))) {
      await store.progress(lease,"NEEDS_REVIEW",report)
      return true
    }
    let operations
    try {
      operations = plan({schemaVersion:1,documentId,blocks,assignments:analysis.assignments,
        rules:analysis.rules,conflicts:analysis.conflicts,capabilities:docxCapabilities})
      if (operations.some(op=>locked.has(op.rule.target))) throw Error("Locked")
    } catch {
      await store.progress(lease,"NEEDS_REVIEW",{...report,error:"Check protected targets, roles and settings"})
      return true
    }
    stage = "formatting"
    await store.progress(lease,"FORMATTING",report)
    const candidate = await manuscript.revise(operations)
    stage = "validation"
    await store.progress(lease,"VALIDATING",report)
    await manuscript.validate(candidate,operations)
    const expected = digest(candidate)
    stage = "rendering"
    await store.progress(lease,"RENDERING",report)
    const output = await render(manuscript,candidate,operations)
    if (!active || !await store.renew(lease)) return true
    const before = expected===report.originalHash ? output : await render(manuscript,original,[])
    const {document,preview,...metadata} = output
    if (digest(document)!==expected || metadata.documentHash!==expected || digest(preview)!==metadata.previewHash ||
        digest(before.document)!==report.originalHash || before.documentHash!==report.originalHash ||
        digest(before.preview)!==before.previewHash) throw Error("Artifact mismatch")
    stage = "publication"
    if (active) await store.publish(lease,document,preview,{originalPreview:before.preview,
      report:{...report,operations,...metadata,originalPages:before.pages,originalPreviewHash:before.previewHash}})
  } catch {
    await store.fail(lease,false,{error:"Revision failed",stage})
  } finally {
    active = false
    clearInterval(heartbeat)
    session?.dispose()
  }
  return true
}
