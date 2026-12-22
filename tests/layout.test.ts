import { expect, test } from "vitest"
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { DOMParser, type Element } from "@xmldom/xmldom"
import { Operation, plan } from "@academy/core"
import { docxCapabilities, openManuscript } from "@academy/docx"
import { expandRoleRules } from "@academy/instructions"
import { inspect } from "./comparison.ts"
import { fixture } from "./fixtures/docx.ts"
import { layoutExample, layoutFixture } from "./fixtures/layout.ts"

const attr = (node:Element, tag:string, key="val") =>
  node.getElementsByTagName("w:"+tag)[0]?.getAttribute("w:"+key)
const styles = (input:Uint8Array) => Array.from(new DOMParser()
  .parseFromString(strFromU8(unzipSync(input)["word/styles.xml"]!),"application/xml")
  .getElementsByTagName("w:style"))
const override = {kind:"override",sourceId:"user"}
const setRule = (target:string,feature:string,value:unknown) => ({source:override,ruleId:"setting",target,feature,value})

test("T02 A native levels, direct and inherited settings, title protection and retained content",async () => {
  const {input,output,manuscript,ops,skipped} = await layoutExample()
  const original = inspect(input)
  const saved = inspect(output)
  const section = manuscript.blocks.filter(b => b.kind === "section")
  expect(section.map(b => b.protected)).toEqual([true,false])
  expect(skipped).toEqual([])
  const [title,body] = Array.from(saved.doc.getElementsByTagName("w:sectPr"))
  expect(attr(title!,"type")).toBe("nextPage")
  for (const tag of ["pgSz","pgMar"]) {
    expect(title!.getElementsByTagName("w:"+tag)[0]!.toString()).toBe(body!.getElementsByTagName("w:"+tag)[0]!.toString())
  }
  expect(["w","h"].map(k => attr(body!,"pgSz",k))).toEqual(["11906","16838"])
  expect(["left","right","top","bottom","header","footer","gutter"].map(k => attr(body!,"pgMar",k)))
    .toEqual(["1701","1134","1417","1417","720","720","0"])
  const paragraphs = Array.from(saved.doc.getElementsByTagName("w:p"))
  const find = (prefix:string) => paragraphs.find(p => p.textContent?.startsWith(prefix))!
  const originalParagraphs = Array.from(original.doc.getElementsByTagName("w:p"))
  for (const [i,p] of paragraphs.entries()) {
    if ((i<3 && !p.getElementsByTagName("w:sectPr").length) || p.getElementsByTagName("w:fldChar").length || p.textContent?.startsWith("Źródło"))
      expect(p.toString()).toBe(originalParagraphs[i]!.toString())
  }
  for (const [index,name] of ["Wstęp","1. Metoda","1.1. Dane"].entries()) {
    const p = find(name)
    expect(attr(p,"pStyle")).toBe("Heading"+(index+1))
    expect(attr(p,"outlineLvl")).toBe(String(index))
    expect(attr(p,"keepNext")).toBe("1")
    expect(attr(p,"sz")).toBe(String(32-index*4))
    expect(attr(p,"color")).toBe("153960")
    expect(attr(p,"pageBreakBefore")).toBe(index === 0 ? "1" : undefined)
  }
  const oldStyles = styles(input)
  const newStyles = styles(output)
  expect(newStyles.slice(0,oldStyles.length).map(s => s.toString())).toEqual(oldStyles.map(s => s.toString()))
  expect(newStyles.slice(oldStyles.length).map(s => attr(s,"outlineLvl")).sort()).toEqual(["1","2"])
  const prose = find("Analiza")
  expect(attr(prose,"pStyle")).toBe("Prose")
  expect(attr(prose,"sz")).toBe("24")
  expect(attr(prose,"keepNext")).toBe("0")
  expect(attr(prose,"spacing","after")).toBe("0")
  expect(attr(prose,"spacing","before")).toBeNull()
  expect(attr(prose,"spacing","line")).toBe("360")
  expect(attr(prose,"ind","firstLine")).toBe("720")
  expect(attr(find("Pomiar"),"numId")).toBe("1")
  expect(attr(find("Pomiar"),"ind","hanging")).toBe("360")
  expect(find("Zażółć").getElementsByTagName("w:i")).toHaveLength(1)
  expect(attr(find("Zażółć"),"vertAlign")).toBe("superscript")
  for (const key of ["text","fields","relationships","media"] as const)
    expect(saved.protectedContent[key]).toEqual(original.protectedContent[key])
  expect(await manuscript.revise([])).toEqual(input)
  expect(await manuscript.validate(output,ops)).toEqual(output)
  expect((await openManuscript(output)).blocks.filter(b=>b.kind==="section")).toHaveLength(2)
})

test("T02 visible title numbering, protected fields, table paragraphs and unknowns stay locked",async () => {
  for (const id of ["A","B"] as const) {
    const m = await openManuscript(fixture(id))
    const section = m.blocks.find(b => b.kind === "section")!
    expect(section.protected).toBe(true)
    const protectedP = m.details.find(d => d.fields || d.position)!
    for (const rule of [setRule(section.id,"pageNumbering",{alignment:"center",fontFamily:"Arial",fontSizePt:11,hideFirst:false}),setRule(protectedP.id,"bold",false)]) {
      await expect(m.revise([Operation.parse({type:"applyProperty",documentId:m.documentId,rule})])).rejects.toThrow()
    }
  }
  const {manuscript:m,assignments} = await layoutExample()
  const target = assignments.find(a => a.role === "body")!.id
  for (const rule of [setRule(target,"headingLevel",1),setRule(target,"paperSize","A4"),
      setRule(assignments.find(a=>a.role==="unknown")!.id,"bold",true)]) {
    expect(() => plan({schemaVersion:1,documentId:m.documentId,blocks:m.blocks,assignments,
      capabilities:docxCapabilities,rules:[rule],conflicts:[]})).toThrow()
  }
})

test("T02 preserve landscape sections by default and permit a targeted orientation override",async () => {
  const m = await openManuscript(fixture("C"))
  const target = m.blocks.find(b => b.kind === "section")!.id
  const assignments = m.blocks.map(b=>({id:b.id,role:b.kind==="section"?"section":"unknown"}))
  const {rules,skipped} = expandRoleRules([setRule("section","orientation","portrait")],m.blocks,assignments)
  expect(rules).toHaveLength(0)
  expect(skipped[0]?.target).toBe(target)
  const ops = plan({schemaVersion:1,documentId:m.documentId,blocks:m.blocks,assignments,
    rules:[setRule(target,"orientation","portrait")],conflicts:[],capabilities:docxCapabilities})
  const out = inspect(await m.revise(ops))
  expect(attr(out.doc.documentElement!,"pgSz","orient")).toBe("portrait")
  expect(out.hashes).toEqual(inspect(fixture("C")).hashes)
  expect(out.protectedContent.structure).toEqual(inspect(fixture("C")).protectedContent.structure)
})

test("T02 independent rejection of extra geometry, text or shared-style edits",async () => {
  const {output,ops,manuscript} = await layoutExample()
  for (const [path,from,to] of [
    ["word/document.xml","1701","2000"], ["word/document.xml","Wstęp","Zmiana"],
    ["word/styles.xml","Prose","Changed"],
  ] as const) {
    const parts = unzipSync(output)
    const xml = strFromU8(parts[path]!)
    expect(xml).toContain(from)
    parts[path] = strToU8(xml.replace(from,to))
    await expect(manuscript.validate(zipSync(parts),ops)).rejects.toThrow()
  }
})

test("T02 identifies a field result that spans multiple paragraphs",async () => {
  const parts = unzipSync(layoutFixture())
  const path = "word/document.xml"
  parts[path] = strToU8(strFromU8(parts[path]!).replace("<w:t>Wstęp 2</w:t>",
    "<w:t>Wstęp 2</w:t></w:r></w:p><w:p><w:r><w:t>Cached</w:t></w:r></w:p><w:p><w:r>"))
  const m = await openManuscript(zipSync(parts))
  expect(m.blocks[m.details.findIndex(d => d.text==="Cached")]!.protected).toBe(true)
  expect(m.blocks[m.details.findIndex(d => d.text==="Wstęp")]!.protected).toBe(false)
})

test("T02 heading conversion refuses inherited numbering changes",async () => {
  const parts = unzipSync(layoutFixture())
  const path = "word/styles.xml"
  parts[path] = strToU8(strFromU8(parts[path]!).replace("<w:keepNext/>",
    '<w:keepNext/><w:numPr><w:numId w:val="1"/></w:numPr>'))
  const m = await openManuscript(zipSync(parts))
  const id = m.details.find(d=>d.style==="Prose")!.id
  const rule = setRule(id,"headingLevel",2)
  await expect(m.revise([Operation.parse({type:"applyProperty",documentId:m.documentId,rule})]))
    .rejects.toThrow("inherited numbering")
})

test("T02 role-confirmed title allows page setup even without a native Title style",async () => {
  const parts = unzipSync(layoutFixture())
  const path = "word/document.xml"
  parts[path] = strToU8(strFromU8(parts[path]!).replace('w:val="Title"','w:val="Normal"'))
  const m = await openManuscript(zipSync(parts))
  const assignments = m.blocks.map((b,i)=>({id:b.id, role:b.kind==="section" ? "section" :
    m.details[i]!.text==="Akademia Badawcza" ? "titlePage" : "unknown"}))
  const target = m.blocks.find(b=>b.kind==="section")!.id
  const {rules,skipped} = expandRoleRules([setRule("section","paperSize","A4")],m.blocks,assignments)
  expect(skipped).toEqual([])
  expect(rules).toHaveLength(2)
  const data = {schemaVersion:1,documentId:m.documentId,blocks:m.blocks,assignments,
    conflicts:[],capabilities:docxCapabilities}
  expect(plan({...data,rules})).toHaveLength(2)
  const rotated = plan({...data,rules:[setRule(target,"orientation","landscape")]})
  const saved = inspect(await m.revise(rotated))
  const sections = saved.doc.getElementsByTagName("w:sectPr")
  expect(attr(sections[0]!,"pgSz","orient")).toBe("landscape")
  expect(sections).toHaveLength(1) // The untouched final section remains implicit.
  expect(() => plan({...data,rules:[setRule(target,"pageNumbering",
    {alignment:"center",fontFamily:"Arial",fontSizePt:11,hideFirst:false})]})).toThrow("protected section")
})

test("T02 shared unstyled title allows page setup and preserves title text and unrelated settings",async()=>{
  const parts = unzipSync(fixture("A"))
  const path = "word/document.xml"
  parts[path] = strToU8(strFromU8(parts[path]!).replace('w:val="Title"','w:val="Normal"')
    .replace("</w:body>",'<w:sectPr><w:pgSz w:w="12240" w:h="15840"/>' +
      '<w:pgMar w:left="1440" w:right="1440" w:top="1500" w:bottom="1350" w:header="700" w:footer="710" w:gutter="50"/></w:sectPr></w:body>'))
  const original = zipSync(parts)
  const m = await openManuscript(original)
  const assignments = m.blocks.map(({id,kind},i)=>({id,role:kind==="section" ? "section" : i===0 ? "titlePage" : "unknown"}))
  const {rules,skipped} = expandRoleRules([
    {ruleId:"left",source:{kind:"note",sourceId:"request",line:1},target:"section",feature:"marginLeftMm",value:35},
    {ruleId:"right",source:{kind:"guide",sourceId:"guide",blockId:"p1"},target:"section",feature:"marginRightMm",value:40},
    setRule("titlePage","bold",false),
  ],m.blocks,assignments)
  expect(skipped).toMatchObject([{target:m.blocks[0]!.id,reason:"protected"}])
  const ops = plan({schemaVersion:1,documentId:m.documentId,blocks:m.blocks,assignments,rules,
    conflicts:[],capabilities:docxCapabilities})
  const output = await m.revise(ops)
  const doc = inspect(output).doc
  expect(doc.getElementsByTagName("w:sectPr")).toHaveLength(1)
  expect(doc.getElementsByTagName("w:p")[0]!.toString()).toBe(inspect(original).doc.getElementsByTagName("w:p")[0]!.toString())
  expect(["left","right","top","bottom","header","footer","gutter"].map(k=>attr(doc.documentElement!,"pgMar",k)))
    .toEqual(["1984","2268","1500","1350","700","710","50"])
  const comparison = await m.compare(output,ops,assignments)
  expect(comparison.items).toMatchObject([{category:"pageSetup",changes:[{feature:"marginLeftMm"},{feature:"marginRightMm"}]}])
})
