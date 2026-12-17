import { expect, test } from "vitest"
import { DOMParser, type Element } from "@xmldom/xmldom"
import { Rule } from "@academy/core"
import { formatParagraph } from "../packages/docx/src/paragraph.ts"
import { W } from "../packages/docx/src/package.ts"

const paragraph = (content:string) => new DOMParser()
  .parseFromString(`<x:p xmlns:x="${W}">${content}</x:p>`,"application/xml").documentElement!
const nodes = (el:Element, name:string) => Array.from(el.getElementsByTagNameNS(W,name))
const attr = (el:Element, tag:string, key="val") => nodes(el,tag)[0]!.getAttributeNS(W,key)
const rule = (feature:string, value:unknown) => Rule.parse({
  target:"para1",ruleId:feature,source:{kind:"override",sourceId:"ui"},feature,value,
})

test("T02 updates only requested run properties, preserving links, fields and script", () => {
  const p = paragraph(`<x:r><x:rPr><x:i/><x:color x:val="000000" x:themeColor="accent1"
    x:themeTint="FF"/><x:sz x:val="18"/></x:rPr><x:t>Łódź</x:t></x:r>
    <x:hyperlink><x:r><x:t>link</x:t></x:r></x:hyperlink>
    <x:r><x:rPr><x:vertAlign x:val="superscript"/></x:rPr><x:t>2</x:t></x:r>
    <x:r><x:rPr><x:vertAlign x:val="subscript"/></x:rPr><x:t>3</x:t></x:r>
    <x:fldSimple x:instr="PAGE"><x:r><x:t>1</x:t></x:r></x:fldSimple>
    <x:r><x:fldChar x:fldCharType="begin"/></x:r><x:r><x:instrText>PAGE</x:instrText></x:r>
    <x:r><x:fldChar x:fldCharType="separate"/></x:r><x:r><x:t>1</x:t></x:r>
    <x:r><x:fldChar x:fldCharType="end"/></x:r><x:r><x:t>Wynik</x:t></x:r>`)
  const runs = nodes(p,"r")
  const protectedRuns = () => runs.slice(1,-1).map(run => run.toString())
  const before = protectedRuns()
  formatParagraph(p,[rule("color","aabbcc"),rule("fontFamily","Arial"),rule("fontSizePt",12)])
  expect(protectedRuns()).toEqual(before)
  for (const run of [runs[0]!,runs.at(-1)!]) {
    expect(attr(run,"color")).toBe("AABBCC")
    expect(attr(run,"color","themeColor")).toBeNull()
    expect(attr(run,"color","themeTint")).toBeNull()
    expect(attr(run,"sz")).toBe("24")
    expect(attr(run,"rFonts","ascii")).toBe("Arial")
  }
  expect(nodes(p,"i")).toHaveLength(1)
})

test("T02 explicit emphasis toggles override inherited defaults and direct values", () => {
  const p = paragraph('<x:r><x:rPr><x:rStyle x:val="A"/><x:b/><x:u x:val="double"/></x:rPr><x:t>1</x:t></x:r>')
  formatParagraph(p,[rule("bold",false),rule("italic",true),rule("underline",false)])
  const r = nodes(p,"r")[0]!
  expect(["b","bCs","i","iCs","u","rStyle"].map(k => attr(r,k))).toEqual(["0","0","1","1","none","A"])
  formatParagraph(p,[rule("underline",true)])
  expect(attr(r,"u")).toBe("single")
  expect(attr(r,"b")).toBe("0")
})

test("T02 hanging indent cancels first-line and character offsets while preserving omitted sides", () => {
  const p = paragraph('<x:pPr><x:ind x:start="100" x:startChars="12" x:leftChars="6" x:right="70" x:firstLineChars="150" x:firstLine="320"/></x:pPr>')
  formatParagraph(p,[rule("firstLineMm",-12.7),rule("leftIndentMm",25.4)])
  expect(attr(p,"ind","hanging")).toBe("720")
  expect(attr(p,"ind","left")).toBe("1440")
  expect(attr(p,"ind","right")).toBe("70")
  for (const key of ["start","startChars","leftChars","firstLine","firstLineChars"])
    expect(attr(p,"ind",key)).toBeNull()
  formatParagraph(p,[rule("firstLineMm",0),rule("rightIndentMm",0)])
  expect(attr(p,"ind","firstLine")).toBe("0")
  expect(attr(p,"ind","right")).toBe("0")
  expect(attr(p,"ind","hanging")).toBeNull()
})

test("T02 native heading and pagination flags preserve numbering and omitted line spacing", () => {
  const p = paragraph(`<x:pPr><x:pStyle x:val="Manual"/><x:keepLines/><x:numPr><x:numId x:val="1"/></x:numPr>
    <x:spacing x:line="360" x:before="120"/><x:sectPr/></x:pPr><x:r><x:t>1. Metoda</x:t></x:r>`)
  const rules = [rule("pageBreakBefore",true),rule("keepTogether",false),rule("keepWithNext",true),
    rule("widowControl",false),rule("spaceBeforePt",0),rule("headingLevel",2)]
  formatParagraph(p,rules,"Heading2")
  const once = p.toString()
  formatParagraph(p,rules,"Heading2")
  expect(p.toString()).toBe(once)
  expect(["pStyle","keepNext","keepLines","pageBreakBefore","widowControl","numId","outlineLvl"].map(k=>attr(p,k)))
    .toEqual(["Heading2","1","0","1","0","1","1"])
  expect(attr(p,"spacing","before")).toBe("0")
  expect(attr(p,"spacing","line")).toBe("360")
  expect(nodes(p,"pPr")[0]!.lastChild!.localName).toBe("sectPr")
  expect(p.textContent?.trim()).toBe("1. Metoda")
})

test("refuses ambiguous properties and unbound heading styles", () => {
  expect(() => formatParagraph(paragraph("<x:pPr/><x:pPr/>"),[rule("bold",true)])).toThrow()
  expect(() => formatParagraph(paragraph(""),[rule("headingLevel",1)])).toThrow()
})
