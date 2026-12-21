import { DOMParser } from "@xmldom/xmldom"
import { expect,test } from "vitest"
import { Rule } from "@academy/core"
import { W } from "../packages/docx/src/package.ts"
import { compareTableText, tableReader } from "../packages/docx/src/compareTable.ts"
import { formatTable } from "../packages/docx/src/table.ts"

const xml = (s:string)=>new DOMParser().parseFromString('<w:root xmlns:w="'+W+'">'+s+'</w:root>',"application/xml")
const rule = (feature:string,value:unknown)=>Rule.parse({ruleId:"check",source:{kind:"override",sourceId:"test"},
  target:"table",feature,value})
const minimal = rule("tableBorders",{top:"single",bottom:"single",headerBottom:"single",left:"none",right:"none",
  insideHorizontal:"none",insideVertical:"none"})
const edges = ["top","left","bottom","right","insideH","insideV"]
const grid = "<w:tblBorders>"+edges.map(s=>'<w:'+s+' w:val="single"/>').join("")+"</w:tblBorders>"
function table(props=grid,override="") {
  const cell = (pr="")=>'<w:tc><w:tcPr>'+pr+'</w:tcPr><w:p><w:r><w:t>abc</w:t></w:r></w:p></w:tc>'
  const row = '<w:tr>'+cell()+cell()+'</w:tr>'
  return xml('<w:tbl><w:tblPr>'+props+'</w:tblPr><w:tr>'+cell(override)+cell()+'</w:tr>'+row+row+'</w:tbl>')
    .getElementsByTagNameNS(W,"tbl")[0]!
}

test("T09 effective table grid includes style inheritance and explicit opposing cell edges",()=>{
  const read = tableReader(xml('<w:style w:type="table" w:styleId="Grid"><w:tblPr>'+grid+'</w:tblPr></w:style>'))
  const t = table('<w:tblStyle w:val="Grid"/>')
  expect(read(t,minimal)).toBe("Full grid")
  const full = rule("tableBorders",{top:"single",bottom:"single",left:"single",right:"single",
    insideHorizontal:"single",insideVertical:"single",headerBottom:"single"})
  formatTable(t,true,[full],new Map())
  expect(read(t,full)).toBe("Full grid")
  formatTable(t,true,[minimal],new Map())
  expect(read(t,minimal)).toBe("Top, header and bottom borders")
  expect(read(table(""),minimal)).toBe("No borders")
  expect(read(table(grid,'<w:tcBorders><w:right w:val="double"/></w:tcBorders>'),minimal)).toContain("double")
  expect(read(table('<w:tblStyle w:val="Missing"/>'),minimal)).toBeUndefined()
})

test("T09 reads the actual header and table text as well as a more specific cell override",()=>{
  const read = tableReader(undefined)
  const t = table(grid,'<w:shd w:val="clear" w:fill="AABBCC"/>')
  const cell = t.getElementsByTagNameNS(W,"tc")[0]!
  const repeat = rule("repeatHeader",true)
  const clear = rule("clearHeaderShading",true)
  const align = rule("alignment","right")
  const text = rule("tableText",{header:{alignment:"center"}})
  expect(read(t,repeat)).toBe("Off")
  expect(read(t,clear)).toContain("#AABBCC")
  const original = table(grid,'<w:shd w:val="clear" w:fill="AABBCC"/>')
  expect(read(cell,align)).toBe("Left")
  formatTable(t,true,[repeat,clear,text],new Map([[cell,[align]]]))
  const saved = tableReader(undefined)
  expect(saved(t,repeat)).toBe("On")
  expect(saved(t,clear)).toBe("No shading")
  if (text.feature!=="tableText") throw Error()
  const changes = compareTableText(original,t,text,true,read,saved,
    new Map([[original.getElementsByTagNameNS(W,"tc")[0]!,new Set(["alignment"])]]))
  expect(changes).toEqual([{feature:"alignment",detail:"Row 1, column 2",before:"Left",after:"Centered"}])
  expect(saved(cell,align)).toBe("Right")
  const mixed = rule("tableText",{header:{alignment:"center",fontFamily:"Arial"}})
  if (mixed.feature!=="tableText") throw Error()
  const partial = compareTableText(original,t,mixed,true,read,saved)
  expect(partial.filter(c=>c.before!==undefined)).toHaveLength(2)
  expect(partial.find(c=>c.feature==="fontFamily")).toMatchObject({detail:"Header · 2 cells",before:undefined})
})

test("T09 equal distributions still reveal opposing header and body changes",()=>{
  const original = table()
  const changed = table()
  const target = rule("tableText",{header:{alignment:"left"},body:{alignment:"center"}})
  const prior = rule("tableText",{header:{alignment:"center"},body:{alignment:"left"}})
  for (const [t,text] of [[original,prior],[changed,target]] as const) {
    const row = t.getElementsByTagNameNS(W,"tr")[2]!
    t.removeChild(row)
    formatTable(t,true,[text],new Map())
  }
  if (target.feature!=="tableText") throw Error()
  expect(compareTableText(original,changed,target,true,tableReader(undefined),tableReader(undefined))).toEqual([
    {detail:"Header · 2 cells",feature:"alignment",before:"Centered",after:"Left"},
    {detail:"Body · 2 cells",feature:"alignment",before:"Left",after:"Centered"},
  ])
})
