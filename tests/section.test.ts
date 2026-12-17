import { expect, test } from "vitest"
import { DOMParser, type Element } from "@xmldom/xmldom"
import { Rule } from "@academy/core"
import { formatSection } from "../packages/docx/src/section.ts"
import { W } from "../packages/docx/src/package.ts"

const section = (content = "") => new DOMParser()
  .parseFromString(`<x:sectPr xmlns:x="${W}">${content}</x:sectPr>`,"application/xml").documentElement!
const rule = (feature:string, value:unknown) => Rule.parse({
  target:"section1",ruleId:feature,feature,value,source:{kind:"override",sourceId:"user"},
})
const attrs = (el:Element, name:string, keys:string[]) => keys.map(k =>
  el.getElementsByTagNameNS(W,name)[0]!.getAttributeNS(W,k))

test("T02 inserts geometry in schema order and converts millimeters to integer twips", () => {
  const part = section('<x:footerReference x:type="default"/><x:type x:val="nextPage"/><x:pgNumType x:start="3"/><x:cols/>')
  const rules = [rule("paperSize","A4"),rule("marginTopMm",20),rule("marginRightMm",25.4),
    rule("marginBottomMm",15),rule("marginLeftMm",30),rule("headerDistanceMm",0),
    rule("footerDistanceMm",10),rule("gutterMm",5)]
  formatSection(part,rules)
  expect(Array.from(part.childNodes,n=>n.localName)).toEqual(["footerReference","type","pgSz","pgMar","pgNumType","cols"])
  expect(attrs(part,"pgSz",["w","h"])).toEqual(["11906","16838"])
  expect(attrs(part,"pgMar",["top","right","bottom","left","header","footer","gutter"]))
    .toEqual(["1134","1440","850","1701","0","567","283"])
  const once = part.toString()
  formatSection(part,[...rules].reverse())
  expect(part.toString()).toBe(once)
})

test("T02 changes only targeted margins, preserving landscape and signed margins", () => {
  const part = section('<x:pgSz x:w="16838" x:h="11906" x:orient="landscape" x:code="9"/>' +
    '<x:pgMar x:top="-1320" x:right="1010" x:left="1100" x:bottom="800" x:header="300" x:footer="200" x:gutter="70"/>')
  const before = part.toString()
  formatSection(part,[rule("gutterMm",0)])
  expect(part.toString()).toBe(before.replace('x:gutter="70"','x:gutter="0"'))
  formatSection(part,[rule("paperSize","A5")])
  expect(attrs(part,"pgSz",["w","h","orient","code"])).toEqual(["11906","8391","landscape",null])
  formatSection(part,[rule("orientation","portrait")])
  expect(attrs(part,"pgSz",["w","h","orient"])).toEqual(["8391","11906","portrait"])
})

test("T02 orientation swaps custom dimensions, independent of previous orientation metadata", () => {
  const part = section('<x:pgSz x:w="13000" x:h="18000"/>')
  formatSection(part,[rule("orientation","landscape")])
  expect(attrs(part,"pgSz",["w","h","orient"])).toEqual(["18000","13000","landscape"])
  expect(part.getElementsByTagNameNS(W,"pgMar")).toHaveLength(0)
})

test("T02 creating a margin record initializes required fields but leaves size implicit", () => {
  const part = section()
  formatSection(part,[rule("marginTopMm",0)])
  expect(attrs(part,"pgMar",["top","right","bottom","left","header","footer","gutter"]))
    .toEqual(["0","1440","1440","1440","720","720","0"])
  expect(part.getElementsByTagNameNS(W,"pgSz")).toHaveLength(0)
})

test("T02 rejects impossible page dimensions and ambiguous or misdirected edits before writing", () => {
  const part = section()
  const before = part.toString()
  for (const rules of [
    [rule("paperSize","A5"),rule("marginLeftMm",100),rule("marginRightMm",45),rule("gutterMm",10)],
    [rule("orientation","landscape"),rule("marginTopMm",250)],
    [rule("footerDistanceMm",400)], [rule("orientation","portrait"),rule("orientation","landscape")],
    [rule("bold",true)],
  ]) {
    expect(() => formatSection(part,rules)).toThrow()
    expect(part.toString()).toBe(before)
  }
  expect(() => formatSection(section("<x:pgMar/><x:pgMar/>"),[rule("gutterMm",1)])).toThrow()
})
