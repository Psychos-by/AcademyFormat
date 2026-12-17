import { expect, test } from "vitest"
import { Block, Operation } from "@academy/core"
import { openManuscript } from "@academy/docx"
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { fixture } from "./fixtures/docx.ts"
import { inspect } from "./comparison.ts"

const main = "word/document.xml"
function edit(input: Uint8Array, change: (xml:string) => string, part = main) {
  const parts = unzipSync(input)
  const original = strFromU8(parts[part]!)
  const changed = change(original)
  expect(changed).not.toBe(original)
  parts[part] = strToU8(changed)
  return zipSync(parts)
}

test.each(["A","B","C"] as const)("T01 %s immutable no-op and stable private anchors", async id => {
  const input = fixture(id)
  const source = input.slice()
  const manuscript = await openManuscript(input)
  input.fill(0)
  const copy = await manuscript.revise([])
  expect(copy).toEqual(source)
  copy.fill(0)
  const next = await manuscript.revise([])
  expect(next).toEqual(source)
  const again = await openManuscript(next)
  expect(again.documentId).toBe(manuscript.documentId)
  expect(again.blocks).toEqual(manuscript.blocks)
  expect(again.blocks.map(b => Block.parse(b))).toEqual(again.blocks)
  expect(new Set(again.blocks.map(b => b.id)).size).toBe(again.blocks.length)
  expect(again).not.toHaveProperty("anchors")
  expect(inspect(next).protectedContent).toEqual(inspect(source).protectedContent)
})

test("title pages, nested cells, fields, notes and section metadata", async () => {
  const a = await openManuscript(fixture("A"))
  expect(a.blocks[0]!.protected).toBe(true)
  expect(a.details.some(d => d.style === "Heading1")).toBe(true)
  const c = await openManuscript(fixture("C"))
  expect(c.blocks.map(b => b.kind)).toEqual(expect.arrayContaining(["section","figure","footnote"]))
  expect(c.details.filter(d => d.fields)).toHaveLength(2)
  expect(c.details.filter(d => d.images)).toHaveLength(2)
  expect(c.details.find(d => d.text === "Wewnątrz")!.position).toEqual({table:2,row:1,column:1})
  expect(c.blocks.filter(b => b.kind === "cell" || b.kind === "table").every(b => b.protected)).toBe(true)
})

test("copy-on-write header edit only affects the authorized table", async () => {
  const input = fixture("B")
  const m = await openManuscript(input)
  const tables = m.blocks.filter(b => b.kind === "table")
  expect(tables.map(t => t.protected)).toEqual([false,false,false,true])
  const op = Operation.parse({ type: "applyProperty", documentId: m.documentId,
    rule: { target: tables[0]!.id, source: {kind:"override",sourceId:"user"},
      feature:"repeatHeader", value:false, ruleId:"header" } })
  const output = await m.revise([op])
  expect(inspect(output).xml()).toBe(inspect(input).xml().replace("<w:tblHeader/>",'<w:tblHeader w:val="0"/>'))
  expect(inspect(output).hashes).toEqual(inspect(input).hashes)
  await expect(m.validate(output)).rejects.toThrow()
  await expect(m.validate(edit(output, xml => xml.replace("12,50","1")), [op])).rejects.toThrow()
  await expect(m.revise([{...op,documentId:"other"}])).rejects.toThrow()
  await expect(m.revise([op,op])).rejects.toThrow()
  tables[3]!.protected = false
  tables[3]!.confirmedHeader = true
  await expect(m.revise([{...op,rule:{...op.rule,target:tables[3]!.id}}])).rejects.toThrow()
  expect(await m.revise([])).toEqual(input)
})

test.each([
  ["paragraph", "A", /<w:p>.*?<\/w:p>/],
  ["field", "C", /<w:instrText[^>]*>.*?<\/w:instrText>/],
  ["image", "C", /<w:drawing>.*?<\/w:drawing>/s],
  ["cell value", "B", /12,50/],
] as const)("T08 rejects missing %s", async (_, id, pattern) => {
  const bytes = fixture(id)
  const m = await openManuscript(bytes)
  await expect(m.validate(edit(bytes, xml => xml.replace(pattern,"")))).rejects.toThrow()
})

test("T08 rejects media, relationship and side-part changes", async () => {
  const bytes = fixture("C")
  const m = await openManuscript(bytes)
  const parts = unzipSync(bytes)
  parts["word/media/pixel.png"] = Uint8Array.of(1)
  await expect(m.validate(zipSync(parts))).rejects.toThrow()
  await expect(m.validate(edit(bytes, xml => xml.replace("media/pixel.png","styles.xml"),
    "word/_rels/document.xml.rels"))).rejects.toThrow()
  await expect(m.validate(edit(bytes, xml => xml.replace("PAGE","DATE"),"word/footer1.xml"))).rejects.toThrow()
})

test("T10 rejects oversized, corrupt, encrypted and invalid XML inputs without exposing content", async () => {
  const bytes = fixture("A")
  const encrypted = bytes.slice()
  encrypted[6] = 1
  const macro = unzipSync(bytes)
  macro["word/vbaProject.bin"] = Uint8Array.of(1)
  for (const bad of [new Uint8Array(25 * 1024 * 1024 + 1), bytes.slice(0,40), encrypted,
    zipSync(macro), edit(bytes,xml => "<!DOCTYPE doc>" + xml),
    edit(bytes,xml => xml.replace("Próba A","<x>".repeat(129) + "</x>".repeat(129))),
    edit(bytes,xml => xml.replace("</w:body>","<invalid/>")),
    edit(bytes,xml => xml.replace("document.main+xml","template.main+xml"),"[Content_Types].xml"),
    edit(bytes,xml => xml.replace("styles.xml","missing.xml"),"word/_rels/document.xml.rels")]) {
    await expect(openManuscript(bad)).rejects.toThrow(/^Invalid or unsupported DOCX$/)
  }
})

test("T10 validates referenced IDs and tolerates equivalent namespace prefixes", async () => {
  const original = fixture("A")
  await expect(openManuscript(edit(original, xml => xml.replace('r:id="link"', 'r:id="missing"'))))
    .rejects.toThrow("Invalid or unsupported DOCX")
  const alternate = edit(original, xml => xml.replaceAll("w:", "word:").replace("xmlns:w=", "xmlns:word="))
  const a = await openManuscript(original)
  const b = await openManuscript(alternate)
  expect(b.details.map(d => d.text)).toEqual(a.details.map(d => d.text))
  expect(b.documentId).not.toBe(a.documentId)
})
