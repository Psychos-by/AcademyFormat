import { expect, test } from "vitest"
import { Operation } from "@academy/core"
import { openManuscript } from "@academy/docx"
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { fixture } from "./fixtures/docx.ts"
import { readPackage, W } from "../packages/docx/src/package.ts"
import { hasToc } from "../packages/docx/src/pagination.ts"

const style = {alignment:"right",fontFamily:"Times New Roman",fontSizePt:11.5,hideFirst:true}
function operation(m:Awaited<ReturnType<typeof openManuscript>>,feature:string,value:unknown) {
  const target = m.blocks.find(b=>b.kind==="section")!.id
  return Operation.parse({type:"applyProperty",documentId:m.documentId,rule:{
    target,ruleId:feature,feature,value,source:{kind:"override",sourceId:"user"},
  }})
}

test("T05 A adds one continuous PAGE field, hides the first number and requests TOC refresh",async ()=>{
  const input = fixture("A")
  const m = await openManuscript(input)
  expect(m.warnings.some(w=>w.reason==="toc-refresh-required")).toBe(true)
  const refresh = operation(m,"refreshToc",true)
  const original = await readPackage(input)
  for (const alignment of ["right","center"]) {
    const edits = [operation(m,"pageNumbering",{...style,alignment}),refresh]
    const output = await m.revise(edits)
    const pkg = await readPackage(output)
    const footer = pkg.docs.get("word/footer1.xml")!
    expect(Array.from(footer.getElementsByTagNameNS(W,"instrText"),el=>el.textContent)).toEqual(["PAGE"])
    expect(footer.getElementsByTagNameNS(W,"jc")[0]!.getAttributeNS(W,"val")).toBe(alignment)
    expect(footer.getElementsByTagNameNS(W,"sz")[0]!.getAttributeNS(W,"val")).toBe("23")
    expect(footer.getElementsByTagNameNS(W,"rFonts")[0]!.getAttributeNS(W,"ascii")).toBe(style.fontFamily)
    expect(pkg.body.getElementsByTagNameNS(W,"pgNumType")).toHaveLength(0)
    expect(pkg.body.getElementsByTagNameNS(W,"titlePg")[0]!.getAttributeNS(W,"val")).toBe("true")
    expect(pkg.body.getElementsByTagNameNS(W,"footerReference")).toHaveLength(1)
    expect(pkg.body.getElementsByTagNameNS(W,"instrText")[0]!.toString())
      .toBe(original.body.getElementsByTagNameNS(W,"instrText")[0]!.toString())
    expect(pkg.docs.get("word/settings.xml")!.getElementsByTagNameNS(W,"updateFields")[0]!.getAttributeNS(W,"val")).toBe("true")
    const parts = unzipSync(output)
    parts["word/footer1.xml"] = strToU8(footer.toString().replace("PAGE","NUMPAGES"))
    await expect(m.validate(zipSync(parts),edits)).rejects.toThrow()
  }
  expect(await m.revise([])).toEqual(input)
})

test("T05 C preserves numbered landscape sections and refuses duplicate fields",async ()=>{
  const input = fixture("C")
  const m = await openManuscript(input)
  expect(await m.revise([])).toEqual(input)
  await expect(m.revise([operation(m,"pageNumbering",style)])).rejects.toThrow()
  await expect(m.revise([operation(m,"refreshToc",true)])).rejects.toThrow()
})

test("T05 split TOC instructions survive toggling settings, external fields prevent updates",async ()=>{
  const parts = unzipSync(fixture("A"))
  const xml = strFromU8(parts["word/document.xml"]!).replace("TOC","TO</w:instrText></w:r><w:r><w:instrText>C")
  parts["word/document.xml"] = strToU8(xml)
  const pkg = await readPackage(zipSync(parts))
  expect(hasToc(pkg.body)).toBe(true)
  const m = await openManuscript(pkg.original)
  const updated = await openManuscript(await m.revise([operation(m,"refreshToc",true)]))
  const output = await readPackage(await updated.revise([operation(updated,"refreshToc",false)]))
  expect(output.body.toString()).toBe(pkg.body.toString())
  const flags = output.docs.get("word/settings.xml")!.getElementsByTagNameNS(W,"updateFields")
  expect(flags).toHaveLength(1)
  expect(flags[0]!.getAttributeNS(W,"val")).toBe("false")
  parts["word/document.xml"] = strToU8(xml.replace("</w:body>",'<w:p><w:fldSimple w:instr=" INCLUDETEXT "/></w:p></w:body>'))
  const external = await openManuscript(zipSync(parts))
  await expect(external.revise([operation(external,"refreshToc",true)])).rejects.toThrow("External field")
})
