import { StableId } from "@academy/core"
import { readGuideBlocks } from "@academy/docx"

export interface GuideFile {
  sourceId: string
  filename: string
  bytes: Uint8Array
}

export interface GuideBlock {
  text: string
  source: { kind: "guide", sourceId: string, blockId: string, page?: number }
  table?: number
  row?: number
  column?: number
}

type Warning = { code: "no-usable-text", page: number }
type Failure = "unsupported" | "invalid" | "empty" | "limit" | "no-usable-text" | "invalid-source"
type Outcome = { ok: true, blocks: GuideBlock[], warnings: Warning[] } | { ok: false, error: Failure }
export type GuideResult = Pick<GuideFile, "sourceId" | "filename"> & Outcome

const guideLimits = { files: 20, bytes: 10 * 1024 * 1024, pages: 200, characters: 1_000_000, blocks: 20_000 }
const usable = (text: string) => /[\p{L}\p{N}]/u.test(text)

async function pdfGuide(bytes: Uint8Array, sourceId: string): Promise<Outcome> {
  const { getDocument, VerbosityLevel } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const task = getDocument({
    data: new Uint8Array(bytes), stopAtErrors: true, verbosity: VerbosityLevel.ERRORS,
    useWorkerFetch: false, useWasm: false, disableFontFace: true, useSystemFonts: false,
  })
  const blocks: GuideBlock[] = []
  const warnings: Warning[] = []
  let length = 0
  try {
    const pdf = await task.promise
    if (pdf.numPages > guideLimits.pages) return { ok: false, error: "limit" }
    for (let page = 1; page <= pdf.numPages; page++) {
      const current = await pdf.getPage(page)
      const lines: string[] = []
      const reader = current.streamTextContent({ disableNormalization: true }).getReader()
      try {
        while (true) {
          const chunk = await reader.read()
          if (chunk.done) break
          for (const item of chunk.value.items) {
            if (!("str" in item)) continue
            length += item.str.length + 1
            if (length > guideLimits.characters) return { ok: false, error: "limit" }
            lines.push(item.str, item.hasEOL ? "\n" : "")
          }
        }
      } finally {
        await reader.cancel()
        current.cleanup()
      }
      const text = lines.join("").trim()
      // Conservatively flag blank pages too. The UI can let the user confirm them.
      if (!usable(text)) warnings.push({ code: "no-usable-text", page })
      else blocks.push({ text, source: { kind: "guide", sourceId, blockId: "page-" + page, page } })
    }
    return blocks.length ? { ok: true, blocks, warnings } : { ok: false, error: "no-usable-text" }
  } finally {
    await task.destroy()
  }
}

async function extract({ filename, sourceId, bytes }: GuideFile): Promise<Outcome> {
  const ext = /\.(docx|pdf|txt)$/i.exec(filename)?.[1]?.toLowerCase()
  if (!ext) return { ok: false, error: "unsupported" }
  if (!bytes.length) return { ok: false, error: "empty" }
  if (bytes.length > guideLimits.bytes) return { ok: false, error: "limit" }
  const header = new TextDecoder().decode(bytes.subarray(0, 64)).trimStart()
  if (ext === "pdf") {
    if (!header.startsWith("%PDF-")) return { ok: false, error: "invalid" }
    return pdfGuide(bytes, sourceId)
  }

  let rows: Omit<GuideBlock, "source">[]
  if (ext === "docx") {
    rows = await readGuideBlocks(bytes)
  } else {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    if (/^\s*(?:\{\\rtf|%PDF-)/i.test(text) || /[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f]/.test(text))
      return { ok: false, error: "invalid" }
    if (text.length > guideLimits.characters) return { ok: false, error: "limit" }
    rows = text.split(/\r\n?|\n/, guideLimits.blocks + 1).map(text => ({ text }))
  }
  if (rows.length > guideLimits.blocks || rows.reduce((sum, row) => sum + row.text.length, 0) > guideLimits.characters)
    return { ok: false, error: "limit" }
  const blocks = rows.map((row, i): GuideBlock => ({
    ...row, source: { kind: "guide", sourceId, blockId: (ext === "txt" ? "line-" : "block-") + (i + 1) },
  })).filter(block => block.text.trim() || block.table !== undefined)
  if (!blocks.some(block => usable(block.text))) return { ok: false, error: "empty" }
  return { ok: true, blocks, warnings: [] }
}

// Process sequentially to bound simultaneous parser memory. Never leak parser messages.
export async function extractGuides(files: readonly GuideFile[]): Promise<GuideResult[]> {
  if (files.length > guideLimits.files) {
    return files.map(({ sourceId, filename }) => ({ sourceId, filename, ok: false, error: "limit" }))
  }
  const results: GuideResult[] = []
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const { sourceId } of files) {
    if (seen.has(sourceId)) repeated.add(sourceId)
    seen.add(sourceId)
  }
  for (const file of files) {
    const { sourceId, filename } = file
    if (!StableId.safeParse(sourceId).success || repeated.has(sourceId)) {
      results.push({ sourceId, filename, ok: false, error: "invalid-source" })
      continue
    }
    try {
      results.push({ sourceId, filename, ...await extract(file) })
    } catch {
      results.push({ sourceId, filename, ok: false, error: "invalid" })
    }
  }
  return results
}
