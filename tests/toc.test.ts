import { expect,test } from "vitest"
import { Operation } from "@academy/core"
import { openManuscript } from "@academy/docx"
import { strFromU8,strToU8,unzipSync,zipSync } from "fflate"
import { readPackage,W } from "../packages/docx/src/package.ts"
import { fixture,withoutToc } from "./fixtures/docx.ts"
import { previewToc } from "./fixtures/previewToc.ts"

function edit(input:Uint8Array,transform:(xml:string)=>string) {
  const parts = unzipSync(input)
  const path = "word/document.xml"
  parts[path] = strToU8(transform(strFromU8(parts[path]!)))
  return zipSync(parts)
}

async function request(input:Uint8Array) {
  const m = await openManuscript(input)
  const target = m.blocks.find(b=>b.kind==="section")!.id
  const ops = [Operation.parse({type:"applyProperty",documentId:m.documentId,rule:{
    feature:"insertToc",value:true,target,source:{kind:"note",sourceId:"user",line:1},ruleId:"add",
  }})]
  const output = await m.revise(ops)
  return {m,ops,output,warning:await m.tocWarning(output,ops)}
}

test("P19 validates field, cached values, authorized headings and original text separately",async()=>{
  const {manuscript:m,ops,output} = await previewToc()
  const toc = await m.toc(output,ops)
  expect(toc?.entries.map(e=>e.level)).toEqual([1,1,2,3,1])
  const final = await toc!.repaginate([2,3,3,3,3])
  const pkg = await readPackage(final)
  expect(pkg.docs.get("word/settings.xml")?.getElementsByTagNameNS(W,"updateFields")[0]?.getAttributeNS(W,"val")).toBe("true")
  expect(Array.from(pkg.body.getElementsByTagNameNS(W,"instrText"),n=>n.textContent)).toEqual([' TOC \\o "1-3" \\u '])
  expect((await m.compare(final,ops,[])).checks?.[0]?.status).toBe("changed")
  for (const [from,to] of [["1-3","1-9"],["Streszczenie","Other"],[">2</w:t>",">9</w:t>"],
    ["Analiza wyników.","Deleted"],["fldCharType=\"end\"","fldCharType=\"begin\""]] as const)
    await expect(m.validate(edit(final,xml=>xml.replace(from,to)),ops)).rejects.toThrow("Unexpected DOCX change")
  await expect(toc!.repaginate([0])).rejects.toThrow("Invalid TOC")
  const repeated = await request(final)
  expect((await readPackage(repeated.output)).parts.get("word/document.xml")).toEqual(pkg.parts.get("word/document.xml"))
})

test("P19 preserves existing field and cached text on insertion request",async()=>{
  const input = fixture("A")
  const {m,ops,output,warning} = await request(input)
  expect(warning).toBe("toc-refresh-required")
  expect(await m.toc(output,ops)).toBeUndefined()
  expect((await readPackage(output)).body.toString()).toBe((await readPackage(input)).body.toString())
})

test.each(["Contents","Spis treści","Wstęp .... 3","Chapter</w:t><w:tab/><w:t>iv"])(
  "P19 preserves potential manual contents %s",async text=>{
    const input = edit(withoutToc(),xml=>xml.replace("Analiza wyników.",text))
    const {m,ops,output,warning} = await request(input)
    expect(warning).toBe("toc-manual")
    expect((await m.compare(output,ops,[])).items).toEqual([])
    expect((await readPackage(output)).body.toString()).toBe((await readPackage(input)).body.toString())
  })

test("P19 skips uncertain placement, absent headings and conflicting numbering",async()=>{
  for (const input of [
    edit(withoutToc(),xml=>xml.replace('<w:br w:type="page"/>',"")),
    edit(withoutToc(),xml=>xml.replaceAll('w:val="Heading1"','w:val="Normal"')),
    edit(withoutToc(),xml=>xml.replace("</w:body>",'<w:sectPr><w:pgNumType w:start="5"/></w:sectPr></w:body>')),
  ]) {
    const {warning,output} = await request(input)
    expect(warning).toBe("toc-ambiguous")
    expect((await readPackage(output)).body.toString()).toBe((await readPackage(input)).body.toString())
  }
})

test("P19 inserts outside an unstyled title and respects ambiguous boundaries",async()=>{
  const {titleFixture} = await import("./fixtures/title.ts")
  const {AnalysisSession,offlineProvider} = await import("@academy/intelligence")
  const {plan} = await import("@academy/core")
  const {docxCapabilities} = await import("@academy/docx")
  for (const boundary of ["missing","manual","before","section","ambiguous"] as const) {
    const m = await openManuscript(titleFixture(boundary))
    const result = await new AnalysisSession(offlineProvider()).analyze({...m,requirements:[
      {source:{kind:"note",sourceId:"user",line:1},text:"Add a TOC"},
    ]})
    const ops = plan({schemaVersion:1,documentId:m.documentId,blocks:m.blocks,assignments:result.assignments,
      titleStatus:result.titleStatus,rules:result.rules,conflicts:[],capabilities:docxCapabilities})
    const bytes = await m.revise(ops)
    if (boundary==="ambiguous") {
      expect(await m.tocWarning(bytes,ops)).toBe("toc-ambiguous")
      continue
    }
    const xml = (await readPackage(bytes)).body.toString()
    expect(xml.indexOf(" TOC ")).toBeGreaterThan(xml.indexOf("Warszawa 2026"))
    expect((await m.toc(bytes,ops))!.entries.map(e=>e.text)).toEqual(["Wstęp"])
    expect(xml.match(/<w:pageBreakBefore/g)?.length ?? 0).toBe(["missing","before"].includes(boundary) ? 2 : 0)
  }
})
