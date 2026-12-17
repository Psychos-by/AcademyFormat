import { expect, test, vi } from "vitest"
import { SourceLocation } from "@academy/core"
import { extractGuides, resolveRules } from "@academy/instructions"
import { brokenPdf, conflictingNote, guidePdf, polishGuide, rtfGuide, rulesTable } from "./fixtures/guides.ts"

test("T06 D preserves ordered DOCX cells, Polish text and per-file provenance", async () => {
  const [doc, text] = await extractGuides([
    { sourceId: "rules", filename: "Tabela.DOCX", bytes: rulesTable() },
    { sourceId: "notes", filename: "Wytyczne.txt", bytes: polishGuide },
  ])
  if (!doc?.ok || !text?.ok) throw Error("Extraction failed")
  expect(doc.filename).toBe("Tabela.DOCX")
  expect(doc.blocks.map(b => b.text)).toEqual(["Element","Reguła","Treść","Arial 12 pkt"])
  const [a,b,c,d] = doc.blocks
  expect(a!.table).toBeDefined()
  expect(a!.row).toBe(b!.row)
  expect(c!.row).not.toBe(a!.row)
  expect(c!.column).not.toBe(d!.column)
  expect(c!.column).toBe(a!.column)
  expect(d!.source.sourceId).toBe("rules")
  expect(text.blocks.map(b => b.text)).toEqual(["Zażółć gęślą jaźń.","Odstęp 6 pkt."])
  expect(text.blocks[1]!.source).toEqual({ kind: "guide", sourceId: "notes", blockId: "line-3" })
  for (const block of [...doc.blocks,...text.blocks]) SourceLocation.parse(block.source)
})

test("T06 D distinguishes selectable, partially readable and scanned pages", async () => {
  const bytes = await guidePdf("font","spacing")
  const original = bytes.slice()
  const [all, partial, scanned] = await extractGuides([
    { sourceId: "full", filename: "Guide.pdf", bytes },
    { sourceId: "partial", filename: "Pages.pdf", bytes: await guidePdf("scan","font","blank","spacing") },
    { sourceId: "scan", filename: "Image.pdf", bytes: await guidePdf("scan") },
  ])
  if (!all?.ok || !partial?.ok) throw Error("PDF extraction failed")
  expect(bytes).toEqual(original)
  expect(all.blocks.map(b => b.text)).toEqual(["Body text: Arial 11 pt","Spacing: 12 pt"])
  expect(all.warnings).toEqual([])
  expect(partial.blocks.map(b => SourceLocation.parse(b.source))).toEqual([
    { kind: "guide", sourceId: "partial", page: 2, blockId: "page-2" },
    { kind: "guide", sourceId: "partial", page: 4, blockId: "page-4" },
  ])
  expect(partial.warnings.map(w => w.page)).toEqual([1,3])
  expect(scanned).toMatchObject({ ok: false, error: "no-usable-text" })
})

test("T06 D reports invalid guides individually and retains successes", async () => {
  const result = await extractGuides([
    { sourceId: "a", filename: "guide.rtf", bytes: rtfGuide },
    { sourceId: "b", filename: "spoof.txt", bytes: rtfGuide },
    { sourceId: "c", filename: "corrupt.pdf", bytes: brokenPdf },
    { sourceId: "d", filename: "corrupt.docx", bytes: brokenPdf },
    { sourceId: "e", filename: "empty.txt", bytes: new Uint8Array() },
    { sourceId: "f", filename: "binary.txt", bytes: Uint8Array.of(255,255) },
    { sourceId: "g", filename: "notes.txt", bytes: polishGuide },
    { sourceId: "h", filename: "large.txt", bytes: new Uint8Array(10_485_761) },
    { sourceId: "i", filename: "notes.txt", bytes: polishGuide },
    { sourceId: "i", filename: "notes2.txt", bytes: polishGuide },
  ])
  expect(result.map(r => r.ok ? "ok" : r.error)).toEqual([
    "unsupported","invalid","invalid","invalid","empty","invalid","ok","limit","invalid-source","invalid-source",
  ])
  expect(result[2]).toEqual({ sourceId: "c", filename: "corrupt.pdf", ok: false, error: "invalid" })
})

test("T06 D ties conflicting candidate rules to actual TXT and PDF locations and a note", async () => {
  const [doc, text, pdf] = await extractGuides([
    { sourceId: "table", filename: "Tabela.docx", bytes: rulesTable() },
    { sourceId: "notes", filename: "Wytyczne.txt", bytes: polishGuide },
    { sourceId: "pdf", filename: "Guide.pdf", bytes: await guidePdf("font","spacing") },
  ])
  if (!doc?.ok || !text?.ok || !pdf?.ok) throw Error("Extraction failed")
  // Synthetic candidates stand in for the independent requirements analysis in P09.
  expect([text.blocks[1]!.text, pdf.blocks[1]!.text, conflictingNote])
    .toEqual(["Odstęp 6 pkt.", "Spacing: 12 pt", "Odstęp 8 pkt."])
  const base = { target: "p1", feature: "spaceAfterPt" }
  const candidates = [
    { ...base, ruleId: "r1", source: text.blocks[1]!.source, value: 6 },
    { ...base, ruleId: "r2", source: pdf.blocks[1]!.source, value: 12 },
    { ...base, ruleId: "r3", source: { kind: "note", sourceId: "note", line: 1 }, value: 8 },
  ]
  expect(resolveRules(candidates).conflicts).toEqual([{ ...base, ruleIds: ["r1","r2","r3"] }])
  const choice = { ...base, ruleId: "r4", source: { kind: "override", sourceId: "choice" }, value: 0 }
  expect(resolveRules([...candidates, choice])).toMatchObject({
    rules: [choice], overridden: candidates, conflicts: [],
  })
})

test("T06 D limits count, blocks, characters and PDF pages", async () => {
  const files = Array.from({ length: 21 }, (_, i) =>
    ({ sourceId: "file-" + i, filename: "guide.txt", bytes: polishGuide }))
  const batch = await extractGuides(files)
  expect(batch).toHaveLength(21)
  expect(batch.every(result => !result.ok && result.error === "limit")).toBe(true)
  const rejected = await extractGuides([
    { sourceId: "lines", filename: "guide.txt", bytes: new TextEncoder().encode("a\n".repeat(20001)) },
    { sourceId: "chars", filename: "guide.txt", bytes: new Uint8Array(1_000_001).fill(65) },
    { sourceId: "pages", filename: "guide.pdf", bytes: await guidePdf(...Array(201).fill("blank")) },
  ])
  expect(rejected.map(result => result.ok ? "ok" : result.error)).toEqual(["limit","limit","limit"])
})

test("T06 PDF diagnostics omit extracted content and parser errors", async () => {
  const valid = await guidePdf("font")
  const spies = (["log", "info", "warn", "error"] as const)
    .map(method => vi.spyOn(console, method).mockImplementation(() => {}))
  try {
    const results = await extractGuides([
      { sourceId: "valid", filename: "guide.pdf", bytes: valid },
      { sourceId: "bad", filename: "broken.pdf", bytes: brokenPdf },
    ])
    expect(results.map(r => r.ok)).toEqual([true, false])
    expect(spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0)).toBe(0)
  } finally {
    for (const spy of spies) spy.mockRestore()
  }
})
