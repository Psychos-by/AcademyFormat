import { createHash } from "node:crypto"
import { type openManuscript, requestedFonts } from "@academy/docx"
import { convert, RenderError } from "./convert.ts"
import { inspectPdf } from "./pdf.ts"

type Manuscript = Awaited<ReturnType<typeof openManuscript>>
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
const normalize = (name:string) => name.toLowerCase().replace(/[-_\s]/g,"")

// No output leaves this gate until both the DOCX and the preview have been checked.
export async function prepareRevision(manuscript: Manuscript, candidate: Uint8Array,
  operations: Parameters<Manuscript["validate"]>[1] = [], timeoutMs = 60_000) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000)
    throw Error("Invalid preview timeout")
  let document = await manuscript.validate(candidate,operations)
  const requested = await requestedFonts(document)
  const toc = await manuscript.toc(document,operations)
  let entries = toc?.entries
  const deadline = performance.now()+timeoutMs
  let preview = await convert(document,timeoutMs)
  let result = await inspectPdf(preview,entries)
  // Replacing cached digits can itself change the layout. Publish only a
  // matching pair, sharing a single conversion budget across all passes.
  for (let pass=1;toc && entries && result.headingPages;pass++) {
    const numbers = result.headingPages
    if (entries.every((entry,i)=>entry.page===numbers[i])) break
    if (pass>=3) throw new RenderError("invalid PDF")
    document = await toc.repaginate(numbers)
    entries = entries.map((entry,i)=>({...entry,page:numbers[i]!}))
    const remaining = Math.floor(deadline-performance.now())
    if (remaining<1) throw new RenderError("timeout")
    preview = await convert(document,remaining)
    result = await inspectPdf(preview,entries)
  }
  const {pages,sparsePages,fonts} = result
  const missingFonts = requested.filter(name => !fonts.some(font => {
    const actual = normalize(font)
    return actual === normalize(name) ||
      (normalize(name)==="timesnewroman" && /^timesnewromanps(?:bolditalic|bold|italic)?mt$/.test(actual)) ||
      actual.replace(/(?:bolditalic|bold|italic|regular|oblique)?(?:mt)?$/,"") === normalize(name)
  }))
  return {document,preview,documentHash:hash(document),previewHash:hash(preview),
    pages,sparsePages,fonts,requestedFonts:requested,missingFonts}
}

// Keep the publication boundary small. Worker retry and lease renewal belong to P12.
export async function publishRevision(
  store: { publish(lease:string,document:Uint8Array,preview:Uint8Array):Promise<void> },
  lease: string, ...args: Parameters<typeof prepareRevision>
) {
  const {document,preview,...metadata} = await prepareRevision(...args)
  await store.publish(lease,document,preview)
  return metadata
}
