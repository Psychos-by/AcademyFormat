import { expect,test } from "vitest"
import { strFromU8,strToU8,unzipSync,zipSync } from "fflate"
import { Operation } from "@academy/core"
import { openManuscript } from "@academy/docx"
import { fixture } from "./fixtures/docx.ts"

const source = {kind:"guide",sourceId:"department",blockId:"line-2",page:4}
const minimal = {top:"single",bottom:"single",headerBottom:"single",left:"none",right:"none",
  insideHorizontal:"none",insideVertical:"none"}

async function example() {
  const pkg = unzipSync(fixture("B"))
  const doc = "word/document.xml", styles = "word/styles.xml"
  pkg[styles] = strToU8(strFromU8(pkg[styles]!).replace("</w:styles>",`
    <w:style w:type="paragraph" w:styleId="Base">
      <w:pPr><w:spacing w:lineRule="auto" w:line="360"/><w:jc w:val="both"/></w:pPr>
      <w:rPr><w:sz w:val="24"/></w:rPr>
    </w:style>
    <w:style w:type="paragraph" w:styleId="Prose"><w:basedOn w:val="Base"/></w:style></w:styles>`))
  pkg[doc] = strToU8(strFromU8(pkg[doc]!).replace("<w:body>",`<w:body>
    <w:p><w:pPr><w:pStyle w:val="Prose"/></w:pPr><w:r><w:t>Matched</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Prose"/><w:spacing w:line="240"/><w:jc w:val="left"/></w:pPr>
      <w:r><w:rPr><w:sz w:val="22"/></w:rPr><w:t>Example</w:t></w:r></w:p>`))
  const m = await openManuscript(zipSync(pkg))
  const tables = m.blocks.filter(b=>b.kind==="table")
  const table = tables[0]!.id
  const cell = m.blocks.find(b=>b.tableId===table)!.id
  const assignments = m.blocks.map(({id,kind},i)=>({id,role:i<2 ? "body" : kind==="table" ? "dataTable":"unknown"}))
  const op = (target:string,feature:string,value:unknown)=>Operation.parse({
    type:"applyProperty",documentId:m.documentId,rule:{source,target,feature,value,ruleId:target+feature},
  })
  async function report(ops:Operation[]) {
    return m.compare(await m.revise(ops),ops,assignments)
  }
  return {m,op,report,table,cell,assignments,tables}
}

test("T09 inherited no-op, three edits, one border-only table and a protected layout table",async()=>{
  const {m,op,report,table,tables,assignments} = await example()
  const ops = m.blocks.slice(0,2).flatMap(({id})=>[
    op(id,"fontSizePt",12),op(id,"alignment","justify"),op(id,"lineSpacing",{mode:"multiple",value:1.5}),
  ])
  ops.push(op(table,"tableBorders",minimal))
  expect(await report(ops)).toEqual({unverified:0,checks:ops.map(({rule},i)=>({
    ruleId:rule.ruleId,status:i<3?"unchanged":"changed",
  })),items:[
    {category:"paragraph",location:"Main text · Paragraph 2",id:m.blocks[1]!.id,changes:[
      {source,feature:"fontSizePt",before:"11 pt",after:"12 pt"},
      {source,feature:"alignment",before:"Left",after:"Justified"},
      {source,feature:"lineSpacing",before:"1×",after:"1.5×"},
    ]},
    {category:"table",location:"Table 1",id:table,changes:[
      {source,feature:"tableBorders",before:"Full grid",after:"Top, header and bottom borders"},
    ]},
  ]})
  expect(m.warnings).toContainEqual({target:tables.at(-1)!.id,reason:"protected-layout"})
  // A mismatch with the exact submitted output cannot produce a trusted report.
  await expect(m.compare(await m.revise([]),ops,assignments)).rejects.toThrow("Unexpected DOCX change")
})

test("T09 comparing every revision to the immutable original drops restored values",async()=>{
  const {m,op,report}=await example()
  const size = (pt:number)=>report([op(m.blocks[1]!.id,"fontSizePt",pt)])
  for (const pt of [12,14]) {
    expect((await size(pt)).items[0]!.changes).toMatchObject([{before:"11 pt",after:pt+" pt"}])
  }
  expect(await size(11)).toMatchObject({items:[],unverified:0,checks:[{status:"unchanged"}]})
  expect(await report([])).toEqual({checks:[],items:[],unverified:0})
  expect(await report([op(m.blocks[1]!.id,"fontFamily","Georgia")])).toMatchObject({checks:[{status:"unverified"}],items:[],unverified:1,unverifiedByFeature:{fontFamily:1}})
})

test("T09 table, row and cell scopes share one count and preserve the winning source",async()=>{
  const {table,op,report,cell}=await example()
  const exception = op(cell,"alignment","right")
  exception.rule.source = {kind:"note",sourceId:"adjustment",line:2}
  const {items} = await report([op(table,"tableBorders",minimal),
    op(table,"tableText",{header:{alignment:"center"}}),exception])
  expect(items).toHaveLength(1)
  expect(items[0]!.changes).toMatchObject([
    {feature:"tableBorders"},
    {feature:"alignment",detail:"Header · 2 cells",after:"Centered",source},
    {feature:"alignment",detail:"Row 1, column 1",after:"Right",source:exception.rule.source},
  ])
})

test("T09 page geometry, heading, caption and removed break use retained original anchors",async()=>{
  const pkg = unzipSync(fixture("B"))
  const main = "word/document.xml"
  pkg[main] = strToU8(strFromU8(pkg[main]!).replace(/<w:body>[\s\S]*?<\/w:body>/,`<w:body>
    <w:p><w:r><w:t>Prose</w:t></w:r></w:p><w:p><w:r><w:br w:type="page"/></w:r></w:p>
    <w:p><w:r><w:t>Heading</w:t></w:r></w:p><w:p><w:r><w:t>Figure 1. Sample</w:t></w:r></w:p>
    <w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:left="1440"/></w:sectPr></w:body>`))
  const m = await openManuscript(zipSync(pkg))
  const assignments = m.blocks.map(({id},i)=>({id,role:["body","unknown","heading2","caption","section"][i]!}))
  const op = (i:number,feature:string,value:unknown)=>Operation.parse({type:"applyProperty",documentId:m.documentId,
    rule:{source,feature,value,target:m.blocks[i]!.id,ruleId:feature}})
  const ops = [{...op(2,"pageBreakBefore",false),removeBreakId:m.blocks[1]!.id},
    op(2,"headingLevel",2),op(3,"italic",true),op(4,"paperSize","A4"),op(4,"marginLeftMm",20)]
  const {items,unverified} = await m.compare(await m.revise(ops),ops,assignments)
  expect(unverified).toBe(0)
  expect(items).toMatchObject([
    {category:"heading",changes:[{feature:"manualPageBreak"},{feature:"headingLevel",after:"Heading 2"}]},
    {category:"caption",changes:[{feature:"italic",before:"Off",after:"On"}]},
    {category:"pageSetup",changes:[{before:"Letter",after:"A4"},{before:"25.4 mm",after:"20 mm"}]},
  ])
})

test("T09 an unreadable saved alignment requires review, a missing original font does not",async()=>{
  const pkg = unzipSync(fixture("B"))
  const doc = "word/document.xml"
  pkg[doc] = strToU8(strFromU8(pkg[doc]!).replace("<w:body>",
    '<w:body><w:p><w:pPr><w:bidi/></w:pPr><w:r><w:t>Example</w:t></w:r></w:p>'))
  const m = await openManuscript(zipSync(pkg))
  const target = m.blocks[0]!.id
  const ops = [["alignment","justify"],["fontFamily","Georgia"]].map(([feature,value])=>
    Operation.parse({type:"applyProperty",documentId:m.documentId,rule:{source,target,ruleId:feature,feature,value}}))
  const result = await m.compare(await m.revise(ops),ops,m.blocks.map(({id})=>({id,role:id===target?"body":"unknown"})))
  expect(result.checks).toEqual([
    {ruleId:"alignment",status:"unconfirmedOutput"},
    {ruleId:"fontFamily",status:"unverified"},
  ])
  expect(result.items).toHaveLength(0)
})
