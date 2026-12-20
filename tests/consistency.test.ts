import type {Profile} from "@academy/instructions/catalog"
import {expandProfile} from "@academy/instructions"
import {expect,test} from "vitest"
import {strFromU8,strToU8,unzipSync,zipSync} from "fflate"
import {plan} from "@academy/core"
import {docxCapabilities,openManuscript} from "@academy/docx"
import {AnalysisSession,FakeProvider} from "@academy/intelligence"
import {fixture} from "./fixtures/docx.ts"

const part = "word/document.xml"
const xml = (bytes:Uint8Array)=>strFromU8(unzipSync(bytes)[part]!)
function replace(bytes:Uint8Array,transform:(s:string)=>string) {
  const files = unzipSync(bytes)
  files[part] = strToU8(transform(xml(bytes)))
  return zipSync(files)
}
const source = {kind:"note",sourceId:"test",line:1}
const paragraph = (content:string)=>`<w:p><w:r>${content}</w:r></w:p>`
const text = (value:string)=>`<w:t xml:space="preserve">${value}</w:t>`
const body = [
  paragraph('<w:rPr><w:color w:val="0000FF"/><w:u w:val="single"/></w:rPr>'+text("Heading")),
  paragraph(text("    First")),paragraph(text("     Second")),paragraph(text("End")),
  paragraph("<w:tab/>"+text("Third")),paragraph(text("Last  paragraph")),
  paragraph(text("    Quotation")),paragraph(text("A")+"<w:tab/>"+text("B")),
].join("")
const roles = ["heading1","introduction","body","heading2","conclusions","conclusions","quote","appendix"]
test.each(["w akapitach po tytulach nie musi byc wciecia","Pierwszy akapit po tytułach musi być bez wcięcia.",
  "No indentation immediately after headings"])("T02 T07 scoped correction %s",async note=>{
  const doc = await openManuscript(replace(fixture("A"),s=>s.replace(/<w:body>[\s\S]*?<\/w:body>/, "<w:body>"+body+"</w:body>")))
  const previousRoles = doc.blocks.map(({id},i)=>({id,role:roles[i]??"unknown"}))
  const provider = new FakeProvider(()=>({proposals:[{id:"s1",target:"afterHeading",feature:"firstLineMm",value:0}],warnings:[]}))
  const session = new AnalysisSession(provider)
  const base = await session.analyze({...doc,previousRoles,preset:"apa7-pl"})
  const change = await session.analyze({...doc,previousRoles,prior:base.rules,requirements:[{source,text:note}]})
  expect(provider.calls.requirements).toBe(note.startsWith("No ") ? 1 : 0)
  expect(change.applied).toBe(2)
  const ops = plan({schemaVersion:1,documentId:doc.documentId,blocks:doc.blocks,assignments:previousRoles,
    capabilities:docxCapabilities,rules:change.rules,conflicts:[]})
  const bytes = await doc.revise(ops)
  const paragraphs = xml(bytes).split("<w:p>").slice(1).map(s=>s.split("</w:p>")[0]!)
  for (const [i,p] of paragraphs.slice(0,8).entries()) {
    expect(p).toContain('w:line="480"')
    expect(p).toContain('w:color w:val="000000"')
    expect(p).toContain('w:firstLine="'+([2,5,7].includes(i)?720:0)+'"')
  }
  expect(paragraphs[0]).toContain('w:pStyle w:val="Heading1"')
  expect(paragraphs[0]).toContain('w:u w:val="none"')
  expect(paragraphs[3]).toContain('w:pStyle w:val="Heading2"')
  expect(paragraphs[1]).toContain(text("First"))
  expect(paragraphs[2]).toContain(text("Second"))
  expect(paragraphs[4]).not.toContain("<w:tab")
  expect(paragraphs[5]).toContain("Last  paragraph")
  expect(paragraphs[6]).toContain("    Quotation")
  expect(paragraphs[7]).toContain("<w:tab/>")
  await expect(doc.validate(replace(bytes,s=>s.replace("Last  paragraph","Last paragraph")),ops)).rejects.toThrow()
})

test("T03 distinct shaded labels above numeric data enable minimal borders without repeating the row",async()=>{
  const doc = await openManuscript(replace(fixture("B"),s=>s.replace("<w:tblHeader/>","")
    .replace(/<w:tr>.*?<\/w:tr>/,row=>row.replaceAll("</w:tcPr>",'<w:shd w:fill="AAFFAA"/></w:tcPr>'))))
  const tables = doc.blocks.filter(b=>b.kind==="table")
  expect(tables[0]?.confirmedHeader).toBe(true)
  expect(tables[1]?.confirmedHeader).toBe(false)
  const assignments = doc.blocks.map(({id})=>({id,role:id===tables[0]?.id?"dataTable":"unknown"}))
  const {rules} = await new AnalysisSession(new FakeProvider()).analyze({...doc,previousRoles:assignments,preset:"apa7-pl"})
  const ops = plan({schemaVersion:1,documentId:doc.documentId,blocks:doc.blocks,assignments,
    rules,capabilities:docxCapabilities,conflicts:[]})
  const table = xml(await doc.revise(ops)).split("</w:tbl>")[0]!
  expect(table).toContain('<w:insideV w:val="nil"')
  expect(table).toContain('<w:bottom w:val="single"')
  expect(table).toContain('w:ascii="Times New Roman"')
  expect(table).not.toMatch(/w:tblHeader|AAFFAA/)
})

test("a table interrupts the post-heading scope and a missing match cannot broaden it",async()=>{
  const doc = await openManuscript(fixture("B"))
  const previousRoles = doc.blocks.map(({id,kind},i)=>({id,
    role:i===1?"heading1":kind==="paragraph"?"body":"unknown"}))
  const result = await new AnalysisSession(new FakeProvider()).analyze({...doc,previousRoles,
    requirements:[{source,text:"W akapitach po tytułach nie musi być wcięcia"}]})
  expect(result.applied).toBe(0)
  expect(result.unmatched).toHaveLength(1)
})

test("T06 an independent v5 profile controls DOCX typography and keeps unrelated shading and borders",async()=>{
  const original = replace(fixture("B"),s=>s.replace("</w:tcPr>",'<w:shd w:fill="AAFFAA"/></w:tcPr>'))
  const doc = await openManuscript(original)
  const table = doc.blocks.find(b=>b.kind==="table")!
  const assignments = doc.blocks.map(({id},i)=>({id,role:i===0?"body":id===table.id?"dataTable":"unknown"}))
  const profile:Profile = {
    id:"lab",version:"v5",label:"Lab",option:"Lab",description:"",aliases:[],
    rules:{body:{fontFamily:"Arial",fontSizePt:10,color:"2468AC",firstLineMm:0},
      dataTable:{tableText:{all:{fontFamily:"Courier New",fontSizePt:9}}}},
  }
  const {rules} = expandProfile(profile,doc.blocks,assignments)
  expect(rules).toHaveLength(5)
  expect(rules.every(r=>r.source.sourceId==="lab")).toBe(true)
  const operations = plan({schemaVersion:1,documentId:doc.documentId,blocks:doc.blocks,assignments,
    rules,capabilities:docxCapabilities,conflicts:[]})
  const result = xml(await doc.revise(operations))
  const first = result.split("</w:p>")[0]!
  expect(first).toContain('w:ascii="Arial"')
  expect(first).toContain('w:sz w:val="20"')
  expect(first).toContain('w:color w:val="2468AC"')
  expect(first).not.toContain("w:spacing")
  const grid = result.split("</w:tbl>")[0]!
  expect(grid).toContain('w:ascii="Courier New"')
  expect(grid).toContain('w:fill="AAFFAA"')
  expect(grid).toContain('<w:insideV w:val="single"')
  expect(result).not.toContain("Times New Roman")
  expect(await doc.revise([])).toEqual(original)
})

test("T06 profile settings pass through the same bounds as explicit rules",()=>{
  expect(()=>expandProfile({id:"lab",version:"v1",label:"Lab",option:"Lab",description:"",aliases:[],
    rules:{body:{fontSizePt:-5}}},[],[])).toThrow()
})

const page = '<w:br w:type="page"/>'
async function sections(content:string[],labels:string[],preset="apa7-pl") {
  const doc = await openManuscript(replace(fixture("A"),s=>s.replace(/<w:body>[\s\S]*?<\/w:body>/,
    "<w:body>"+content.map(paragraph).join("")+"</w:body>")))
  const session = new AnalysisSession(new FakeProvider(request=>({
    assignments:request.blocks.map(({id},i)=>({id,role:labels[i]??"unknown"})),
  })))
  const result = await session.analyze({...doc,preset})
  const ops = plan({schemaVersion:1,documentId:doc.documentId,blocks:doc.blocks,assignments:result.assignments,
    capabilities:docxCapabilities,rules:result.rules,conflicts:[]})
  return {doc,result,ops,session}
}

test("T02 T07 standalone section titles get heading formatting before the first-prose correction", async()=>{
  const {doc,result,session} = await sections([
    text("Podsumowanie"),text("Podsumowanie wyników badania."),text("Drugi akapit."),
    text("MATERIAŁY ŹRÓDŁOWE"),text("References"),text("Wnioski"),text("Wstęp"),
  ],["conclusions","conclusions","body","bibliography","contents","quote","titlePage"])
  expect(result.model[0]!.role).toBe("conclusions")
  const corrected = await session.analyze({...doc,preset:"apa7-pl",
    corrections:[{id:doc.blocks[0]!.id,role:"body"}]})
  expect(corrected.assignments[0]!.role).toBe("body")
  expect(result.assignments.slice(0,7).map(a=>a.role)).toEqual([
    "heading1","conclusions","conclusions","heading1","contents","quote","titlePage",
  ])
  const change = await session.analyze({...doc,previousRoles:result.assignments,prior:result.rules,
    requirements:[{source,text:"Pierwszy akapit po tytułach musi być bez wcięcia"}]})
  const ops = plan({schemaVersion:1,documentId:doc.documentId,blocks:doc.blocks,assignments:change.assignments,
    capabilities:docxCapabilities,rules:change.rules,conflicts:[]})
  const ps = xml(await doc.revise(ops)).split("<w:p>").slice(1)
  expect(ps[0]).toContain('w:pStyle w:val="Heading1"')
  expect(ps[0]).toContain('w:jc w:val="center"')
  expect(ps[0]).toContain('w:firstLine="0"')
  expect(ps[1]).toContain('w:firstLine="0"')
  expect(ps[2]).toContain('w:firstLine="720"')
})

test.each(["apa7","apa7-pl"])("T02 %s removes only isolated subsection breaks and checks the exact target",async preset=>{
  const {doc,ops} = await sections([
    text("Cover"),page,text("Title"),text("List"),page,text("Subsection"),
    text("Body"),page,text("Detail"),text("More"),page,text("Chapter"),
    text("Inline")+page,text("Another"),text("Last"),page+'<w:tab/>',text("Final"),
  ],["titlePage","unknown","heading2","list","unknown","heading2","body","body","heading3",
    "body","unknown","heading1","body","heading2","body","unknown","heading2"],preset)
  expect(ops.filter(o=>o.removeBreakId).map(o=>o.removeBreakId).sort()).toEqual([doc.blocks[4]!.id,doc.blocks[7]!.id].sort())
  const bytes = await doc.revise(ops)
  expect(xml(bytes).split(page)).toHaveLength(5)
  expect(xml(bytes).match(/<w:p>/g)).toHaveLength(15)
  expect(xml(await doc.revise([])).split(page)).toHaveLength(7)
  await expect(doc.validate(replace(bytes,s=>s.replace(page,"")),ops)).rejects.toThrow()
  await expect(doc.revise(ops.map(o=>o.removeBreakId ? {...o,removeBreakId:doc.blocks[0]!.id} : o)))
    .rejects.toThrow("Invalid page break removal")
})

test("T02 explicit page start overrides the subsection default",async()=>{
  const {doc,result} = await sections([text("Body"),page,text("Title")],["body","unknown","heading2"])
  const rules = result.rules.map(r=>r.feature==="pageBreakBefore" ? {...r,value:true,source} : r)
  const ops = plan({schemaVersion:1,documentId:doc.documentId,blocks:doc.blocks,assignments:result.assignments,
    capabilities:docxCapabilities,rules,conflicts:[]})
  expect(xml(await doc.revise(ops))).toContain(page)
})

test("T02 T07 section inheritance, numbering, scope precedence and preservation on a revision",async()=>{
  const content = [text("Cover"),text("Wstęp"),text("Intro."),text("1. Aim"),text("Main."),
    text("1. List item"),page,text("2. Method"),text("More."),text("2.1 Detail"),text("2.1.1 Notes"),
    text("Quote"),text("Podsumowanie"),text("End."),text("More conclusions."),text("Bibliografia"),
    text("Reference"),text("Appendix"),text("Supplement.")]
  const labels = ["titlePage","heading1","body","heading2","introduction","list","unknown","heading2",
    "body","heading1","heading2","quote","conclusions","body","conclusions","heading1","body","heading1","body"]
  const {doc,result} = await sections(content,labels)
  expect(result.classification.slice(0,content.length).map(c=>[c.section,c.blockRole])).toEqual([
    ["titlePage","titlePage"],["introduction","heading1"],["introduction","paragraph"],
    ["body","heading1"],["body","paragraph"],["body","list"],["body","unknown"],["body","heading1"],
    ["body","paragraph"],["body","heading2"],["body","heading3"],["body","quote"],
    ["conclusions","heading1"],["conclusions","paragraph"],["conclusions","paragraph"],
    ["bibliography","heading1"],["bibliography","reference"],["appendix","heading1"],["appendix","paragraph"],
  ])
  const provider = new FakeProvider(()=>({warnings:[],proposals:[
    {id:"s1",target:"prose",feature:"alignment",value:"justify"},
    {id:"s1",target:"prose",feature:"fontSizePt",value:11},
    {id:"s1",target:"introduction",feature:"fontSizePt",value:13},
    {id:"s1",target:"headings",feature:"color",value:"123456"},
  ]}))
  const change = await new AnalysisSession(provider).analyze({...doc,previousRoles:result.assignments,
    prior:result.rules,requirements:[{source,text:"Justify prose, 11pt except introduction 13pt. Color headings."}]})
  expect(change.classification).toEqual(result.classification)
  expect(provider.calls.structure).toBe(0)
  expect(provider.resolutionCalls).toBe(0)
  const ops = plan({schemaVersion:1,documentId:doc.documentId,blocks:doc.blocks,assignments:change.assignments,
    capabilities:docxCapabilities,rules:change.rules,conflicts:[]})
  const bytes = await doc.revise(ops)
  expect(xml(bytes)).not.toContain(page)
  const ps = xml(bytes).split("<w:p>").slice(1)
  expect(ps.filter(p=>p.includes('w:jc w:val="both"'))).toHaveLength(6)
  expect(ps[2]).toContain('w:sz w:val="26"')
  expect(ps[6]).toContain('w:pStyle w:val="Heading1"')
  expect(ps[6]).toContain('w:jc w:val="center"')
  expect(ps[6]).toContain('w:color w:val="123456"')
  for (const i of [4,7,12,13,17]) {
    expect(ps[i]).toContain('w:jc w:val="both"')
    expect(ps[i]).toContain('w:sz w:val="22"')
  }
})
