import { expect, test } from "vitest"
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { DOMParser } from "@xmldom/xmldom"
import { plan } from "@academy/core"
import { docxCapabilities, openManuscript } from "@academy/docx"
import { expandRoleRules } from "@academy/instructions"
import { inspect } from "./comparison.ts"
import { fixture } from "./fixtures/docx.ts"

const notePart = "word/footnotes.xml"
const source = {kind:"override",sourceId:"user"}
const scope = (target:string,features:Record<string,unknown>) => Object.entries(features)
  .map(([feature,value]) => ({source,ruleId:target+feature,target,feature,value}))
async function example(input:Uint8Array) {
  const m = await openManuscript(input)
  const assignments = m.blocks.map(({id,kind},i) => {
    const {style,text} = m.details[i]!
    const role = kind === "footnote" ? "footnote" : style === "Caption" ?
      (text?.startsWith("Tabela") ? "tableCaption" : "figureCaption") :
      text === "Źródło testowe" ? "bibliography" : "unknown"
    return {id,role}
  })
  const {rules} = expandRoleRules([
    ...scope("caption",{captionParts:{numberBold:true,titleItalic:true},fontSizePt:11}),
    ...scope("figureCaption",{alignment:"center"}),
    ...scope("tableCaption",{alignment:"left"}),
    ...scope("bibliography",{leftIndentMm:12.7,firstLineMm:-12.7}),
    ...scope("footnote",{fontSizePt:10,fontFamily:"Times New Roman",spaceAfterPt:3,firstLineMm:6.35}),
  ],m.blocks,assignments)
  const operations = plan({schemaVersion:1,documentId:m.documentId,blocks:m.blocks,assignments,rules,
    capabilities:docxCapabilities,conflicts:[]})
  return {m,operations,output:await m.revise(operations)}
}

test.each(["A","B"] as const)("T05 %s independent caption scopes and split native runs",async id => {
  const input = fixture(id)
  const {output} = await example(input)
  const {doc} = inspect(output)
  const label = id === "A" ? "Rysunek 1. Schemat" : "Tabela 1. Wyniki"
  const p = Array.from(doc.getElementsByTagName("w:p")).find(p => p.textContent === label)!
  expect(p.getElementsByTagName("w:jc")[0]!.getAttribute("w:val")).toBe(id === "A" ? "center" : "left")
  const [number,title] = Array.from(p.getElementsByTagName("w:r"))
  expect(number!.textContent).toBe(label.split(". ")[0]+". ")
  expect(number!.getElementsByTagName("w:b")).toHaveLength(1)
  expect(number!.getElementsByTagName("w:i")).toHaveLength(0)
  expect(title!.getElementsByTagName("w:i")).toHaveLength(1)
  expect(title!.getElementsByTagName("w:b")).toHaveLength(0)
  expect(title!.getElementsByTagName("w:sz")[0]!.getAttribute("w:val")).toBe("22")
  if (id === "A") {
    const link = doc.getElementsByTagName("w:hyperlink")[0]!
    expect(link.toString()).toBe(inspect(input).doc.getElementsByTagName("w:hyperlink")[0]!.toString())
    expect(link.parentNode!.toString()).toContain('w:left="720"')
    expect(link.parentNode!.toString()).toContain('w:hanging="720"')
  }
})

test.each(["A","C"] as const)("T05 %s apply note typography, retain links, fields, charts and references", async id => {
  const input = fixture(id)
  const {m,operations,output} = await example(input)
  const before = inspect(input)
  const after = inspect(output)
  expect(after.protectedContent.fields).toEqual(before.protectedContent.fields)
  expect(after.protectedContent.relationships).toEqual(before.protectedContent.relationships)
  if (id === "C") expect(after.xml()).toBe(before.xml())
  for (const [part,hash] of Object.entries(before.hashes)) if (part !== notePart) expect(after.hashes[part]).toBe(hash)
  const parts = unzipSync(output)
  const notes = strFromU8(parts[notePart]!)
  const parsed = new DOMParser().parseFromString(notes,"application/xml")
  const [first,second,normal] = Array.from(parsed.getElementsByTagName("w:footnote"))
  for (const n of [first,second]) expect(n!.getElementsByTagName("w:pPr")).toHaveLength(0)
  expect(normal!.textContent).toBe("Przypis.")
  expect(normal!.toString()).toContain('<w:r><w:footnoteRef/></w:r>')
  for (const property of ['w:ascii="Times New Roman"','w:val="20"','w:firstLine="360"','w:after="60"'])
    expect(normal!.toString()).toContain(property)
  parts[notePart] = strToU8(notes.replace("Przypis.","Changed."))
  await expect(m.validate(zipSync(parts),operations)).rejects.toThrow("Unexpected DOCX change")
})

test("T05 ambiguous caption boundaries fail closed",async () => {
  const parts = unzipSync(fixture("A"))
  const path = "word/document.xml"
  parts[path] = strToU8(strFromU8(parts[path]!).replace("Rysunek 1. Schemat","Schemat"))
  await expect(example(zipSync(parts))).rejects.toThrow("Ambiguous caption")
})

test("T05 title protection permits hidden numbering and TOC refresh but no visible title number",async () => {
  const m = await openManuscript(fixture("A"))
  const assignments = m.blocks.map(({id,kind},i) =>
    ({id,role:kind==="section" ? "section" : i===0 ? "titlePage" : "unknown"}))
  const pageNumbering = {alignment:"center",fontFamily:"Arial",fontSizePt:11,hideFirst:true}
  const expand = (hideFirst:boolean) => expandRoleRules(scope("section",{
    pageNumbering:{...pageNumbering,hideFirst},refreshToc:true,marginTopMm:21,
  }),m.blocks,assignments)
  expect(expand(false).rules.map(r=>r.feature)).toEqual(["refreshToc","marginTopMm"])
  const rules = expand(true).rules
  expect(rules.map(r=>r.feature)).toEqual(["pageNumbering","refreshToc","marginTopMm"])
  const operations = plan({schemaVersion:1,documentId:m.documentId,blocks:m.blocks,assignments,rules,
    capabilities:docxCapabilities,conflicts:[]})
  const saved = inspect(await m.revise(operations))
  expect(saved.doc.getElementsByTagName("w:titlePg")).toHaveLength(1)
})
