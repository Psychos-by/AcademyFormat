import { expect, test } from "vitest"
import { DOMParser, type Element } from "@xmldom/xmldom"
import { Rule } from "@academy/core"
import { formatCell } from "../packages/docx/src/cell.ts"
import { W } from "../packages/docx/src/package.ts"

const cell = (content:string) => new DOMParser()
  .parseFromString(`<x:tc xmlns:x="${W}">${content}</x:tc>`, "application/xml").documentElement!
const nodes = (el: Element, name:string) => Array.from(el.getElementsByTagNameNS(W,name))
const rule = (feature:string, value:unknown) => Rule.parse({
  target: "cell1", ruleId: feature, source: { kind:"override", sourceId:"ui" }, feature, value,
})

test("formats text and blank cell marks without changing inline emphasis, numbers or field codes", () => {
  const tc = cell(`<x:p><x:pPr><x:pStyle x:val="A"/><x:numPr/><x:ind x:left="400"/>
    <x:jc x:val="right"/><x:pPrChange/></x:pPr>
    <x:r><x:rPr><x:rStyle x:val="B"/><x:rFonts x:asciiTheme="minorHAnsi" x:cstheme="majorBidi"/>
    <x:b/><x:i/><x:sz x:val="30"/><x:vertAlign x:val="superscript"/></x:rPr><x:t>-2,10</x:t></x:r>
    <x:hyperlink><x:r><x:t>Łódź</x:t></x:r></x:hyperlink>
    <x:r><x:instrText>PAGE</x:instrText></x:r></x:p><x:p/>`)
  const rules = [rule("fontSizePt",10.5),rule("fontFamily","Arial"),rule("alignment","justify"),
    rule("spaceBeforePt",0),rule("spaceAfterPt",6),rule("lineSpacing",{mode:"multiple",value:1.5})]
  const before = tc.textContent
  formatCell(tc,rules)
  const once = tc.toString()
  formatCell(tc,rules)
  expect(tc.toString()).toBe(once)
  expect(tc.textContent).toBe(before)
  const names = (el:Element) => Array.from(el.childNodes).filter(n => n.nodeType===1).map(n => n.localName)
  expect(names(nodes(tc,"pPr")[0]!)).toEqual([
    "pStyle","numPr","snapToGrid","spacing","ind","contextualSpacing","jc","rPr","pPrChange",
  ])
  expect(names(nodes(tc,"rPr")[1]!)).toEqual(["rStyle","rFonts","b","i","sz","szCs","vertAlign"])
  expect(names(nodes(tc,"r")[2]!)).toEqual(["instrText"])
  expect(nodes(tc,"rFonts")).toHaveLength(4)
  for (const fonts of nodes(tc,"rFonts")) {
    expect(fonts.getAttributeNS(W,"hAnsi")).toBe("Arial")
    expect(fonts.hasAttributeNS(W,"asciiTheme")).toBe(false)
    expect(fonts.hasAttributeNS(W,"cstheme")).toBe(false)
  }
  expect(nodes(tc,"sz").map(n => n.getAttributeNS(W,"val"))).toEqual(["21","21","21","21"])
  expect(nodes(tc,"jc").map(n => n.getAttributeNS(W,"val"))).toEqual(["both","both"])
})

test.each([
  ["multiple",1.5,"auto","360"],
  ["exact",12.5,"exact","250"],
  ["atLeast",14,"atLeast","280"],
] as const)("converts %s spacing and suppresses conflicting automatic settings", (mode,value,lineRule,line) => {
  const tc = cell(`<x:p><x:pPr><x:spacing x:beforeAutospacing="1" x:beforeLines="200"
    x:after="80" x:lineRule="auto" x:line="240"/></x:pPr></x:p>`)
  formatCell(tc,[rule("lineSpacing",{mode,value}),rule("spaceBeforePt",0)])
  const spacing = nodes(tc,"spacing")[0]!
  expect(spacing.hasAttributeNS(W,"beforeLines")).toBe(false)
  expect(spacing.getAttributeNS(W,"beforeAutospacing")).toBe("0")
  expect(spacing.getAttributeNS(W,"before")).toBe("0")
  expect(spacing.getAttributeNS(W,"after")).toBe("80")
  expect(spacing.getAttributeNS(W,"lineRule")).toBe(lineRule)
  expect(spacing.getAttributeNS(W,"line")).toBe(line)
  expect(nodes(tc,"snapToGrid")[0]!.getAttributeNS(W,"val")).toBe("0")
})

test("rejects nested cells and unsupported properties", () => {
  expect(() => formatCell(cell("<x:tbl/><x:p/>"), [rule("alignment","right")])).toThrow()
  expect(() => formatCell(cell("<x:p/>"), [rule("bold",true)])).toThrow()
})
