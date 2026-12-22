import { expect, test } from "vitest"
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { plan } from "@academy/core"
import { docxCapabilities, openManuscript } from "@academy/docx"
import { AnalysisSession, FakeProvider } from "@academy/intelligence"
import { inspect } from "./comparison.ts"
import { fixture } from "./fixtures/docx.ts"
import { titleFixture } from "./fixtures/title.ts"

const main = "word/document.xml"
function edit(input:Uint8Array, change:(xml:string)=>string) {
  const pkg = unzipSync(input)
  pkg[main] = strToU8(change(strFromU8(pkg[main]!)))
  return zipSync(pkg)
}

async function apply(input:Uint8Array,opening="Wstęp") {
  const m = await openManuscript(input)
  // Deliberately misclassify the title and layout table as editable content.
  const session = new AnalysisSession(new FakeProvider(req=>req.task!=="structure" ? {} : ({assignments:req.blocks.map(b=>({
    id:b.id,role:b.kind==="table" ? "dataTable" : b.kind==="section" ? "section" :
      b.kind!=="paragraph" ? "unknown" : b.text===opening ? "heading1" : "body",
  }))})))
  const result = await session.analyze({...m,preset:"apa7"})
  const ops = plan({schemaVersion:1,documentId:m.documentId,blocks:m.blocks,assignments:result.assignments,
    rules:result.rules,conflicts:[],capabilities:docxCapabilities})
  const bytes = await m.revise(ops)
  const saved = inspect(bytes)
  const paragraphs = Array.from(saved.doc.getElementsByTagName("w:p"))
  return {m,result,ops,saved,paragraphs,bytes}
}

test.each(["Wstęp","Streszczenie","Spis treści",""])("T02 separate the first opening %s and leave it editable",async opening=>{
  const {result,paragraphs,saved,m,bytes,ops} = await apply(titleFixture("missing",opening))
  expect(result.titleStatus).toBe("detected")
  expect(saved.doc.getElementsByTagName("w:pageBreakBefore")).toHaveLength(1)
  const first = paragraphs[6]!
  expect(first.textContent).toBe(opening || "Zażółć gęślą jaźń.")
  expect(first.getElementsByTagName("w:pageBreakBefore")[0]?.getAttribute("w:val")).toBe("1")
  expect(first.getElementsByTagName("w:sz")[0]?.getAttribute("w:val")).toBe("24")
  expect((await m.compare(bytes,ops,result.assignments)).checks).toContainEqual(
    expect.objectContaining({ruleId:"title-separation",status:"changed"}))
})

test("T02 preserve title typography, logo, layout table, header and numbering while applying margins",async()=>{
  const pkg = unzipSync(fixture("C"))
  const original = strFromU8(pkg[main]!)
  const logo = original.match(/<w:p><w:r><w:drawing>.*?<\/w:drawing><\/w:r><\/w:p>/s)![0]
  const table = inspect(fixture("B")).doc.getElementsByTagName("w:tbl")[0]!.toString()
  const body = strFromU8(unzipSync(titleFixture())[main]!)
    .replace("<w:body>","<w:body>"+logo)
    .replace("<w:r><w:t>Analiza danych",'<w:r><w:rPr><w:i/><w:sz w:val="44"/></w:rPr><w:t>Analiza danych')
    .replace("<w:p><w:r><w:t>Warszawa",table+"<w:p><w:r><w:t>Warszawa")
    .replace("<w:sectPr/>",'<w:sectPr><w:headerReference w:type="default" r:id="header"/><w:footerReference w:type="default" r:id="footer"/><w:pgNumType w:start="5"/><w:titlePg/></w:sectPr>')
  pkg[main] = strToU8(body)
  pkg["word/header1.xml"] = strToU8('<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Header</w:t></w:r></w:p></w:hdr>')
  for (const part of ["word/_rels/document.xml.rels","[Content_Types].xml"]) {
    pkg[part] = strToU8(strFromU8(pkg[part]!).replace(/<[^<>]*footer1.xml[^<>]*\/>/,s=>s+s.replaceAll("footer","header")))
  }
  const input = zipSync(pkg)
  const before = inspect(input)
  const {result,saved} = await apply(input)
  expect(result.titleStatus).toBe("detected")
  expect(result.assignments.some(a=>a.role==="layoutTable")).toBe(true)
  const cover = (doc:typeof saved.doc)=>Array.from(doc.getElementsByTagName("w:p")).slice(0,-2).map(p=>p.toString())
  expect(cover(saved.doc)).toEqual(cover(before.doc))
  expect(saved.doc.getElementsByTagName("w:tbl")[0]!.toString()).toBe(before.doc.getElementsByTagName("w:tbl")[0]!.toString())
  expect(saved.hashes).toEqual(before.hashes)
  for (const tag of ["headerReference","footerReference","pgNumType","titlePg"])
    expect(saved.doc.getElementsByTagName("w:"+tag)[0]!.toString()).toBe(before.doc.getElementsByTagName("w:"+tag)[0]!.toString())
  expect(saved.doc.getElementsByTagName("w:pgMar")[0]?.getAttribute("w:left")).toBe("1440")
})

test("T02 a native single title does not absorb the following prose or require a cover",async()=>{
  const input = edit(titleFixture("single"),xml=>xml.replace("<w:p>",'<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>'))
  const {result,saved,paragraphs} = await apply(input)
  expect(result.titleStatus).toBe("none")
  expect(saved.doc.getElementsByTagName("w:pageBreakBefore")).toHaveLength(0)
  expect(paragraphs[1]!.getElementsByTagName("w:sz")[0]?.getAttribute("w:val")).toBe("24")
})

test.each(["manual","before","section"] as const)("T02 preserve %s separation across heading style changes",async boundary=>{
  const pkg = unzipSync(titleFixture(boundary))
  const styles = "word/styles.xml"
  pkg[styles] = strToU8(strFromU8(pkg[styles]!).replace('<w:outlineLvl',boundary==="before" ?
    '<w:outlineLvl' : '<w:pageBreakBefore/><w:outlineLvl'))
  if (boundary==="before") {
    pkg[styles] = strToU8(strFromU8(pkg[styles]!).replace("</w:styles>",
      '<w:style w:type="paragraph" w:styleId="Opening"><w:pPr><w:pageBreakBefore/></w:pPr></w:style></w:styles>'))
    pkg[main] = strToU8(strFromU8(pkg[main]!).replace("<w:pageBreakBefore/>",'<w:pStyle w:val="Opening"/>'))
  }
  const {result,paragraphs,saved} = await apply(zipSync(pkg))
  expect(result.titleStatus).toBe("detected")
  const first = paragraphs.at(-2)!
  expect(first.getElementsByTagName("w:pStyle")[0]?.getAttribute("w:val")).toBe("Heading1")
  expect(first.getElementsByTagName("w:pageBreakBefore")[0]?.getAttribute("w:val")).toBe(boundary==="before" ? "1" : "0")
  expect(saved.doc.getElementsByTagName("w:br")).toHaveLength(Number(boundary==="manual"))
})

test("T02 ambiguous start stays on the original page for manual review",async()=>{
  const input = edit(titleFixture(),xml=>xml.replace("Wstęp","???"))
  const {result,saved} = await apply(input)
  expect(result.titleStatus).toBe("review")
  expect(saved.doc.getElementsByTagName("w:pageBreakBefore")).toHaveLength(0)
})

test("T02 recognize a short university, author and title before an introduction",async()=>{
  const input = edit(titleFixture(),xml=>xml.replace(/<w:p><w:r><w:t>(Praca magisterska|Warszawa 2026)<\/w:t><\/w:r><\/w:p>/g,""))
  const {result,paragraphs} = await apply(input)
  expect(result.titleStatus).toBe("detected")
  expect(paragraphs.at(-2)!.getElementsByTagName("w:pageBreakBefore")).toHaveLength(1)
})

test("T02 reclassifying an older job drops stale title edits and visible numbering",async()=>{
  const m = await openManuscript(titleFixture())
  const previousRoles = m.blocks.map(({id,kind})=>({id,role:kind==="section" ? "section" : "body"}))
  const source = {kind:"note",sourceId:"old",line:1}
  const prior = [
    {source,ruleId:"title",target:m.blocks[0]!.id,feature:"bold",value:true},
    {source,ruleId:"number",target:m.blocks.at(-1)!.id,feature:"pageNumbering",
      value:{alignment:"center",fontFamily:"Arial",fontSizePt:11,hideFirst:false}},
    {source,ruleId:"body",target:m.blocks.at(-2)!.id,feature:"italic",value:true},
  ]
  const result = await new AnalysisSession(new FakeProvider()).analyze({...m,previousRoles,prior})
  expect(result.rules.map(r=>r.ruleId)).toEqual(["body","title-separation"])
})
