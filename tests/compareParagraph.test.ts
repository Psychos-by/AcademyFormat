import { DOMParser, type Element } from "@xmldom/xmldom"
import type { Rule } from "@academy/core"
import { expect,test } from "vitest"
import { paragraphReader } from "../packages/docx/src/compareParagraph.ts"
import { formatParagraph } from "../packages/docx/src/paragraph.ts"
import { W } from "../packages/docx/src/package.ts"

const xml = (tag:string,content:string) => new DOMParser().parseFromString(
  `<w:${tag} xmlns:w="${W}">${content}</w:${tag}>`,"application/xml")
const run = (props="",text="Sample") => `<w:r><w:rPr>${props}</w:rPr><w:t>${text}</w:t></w:r>`
const paragraph = (props="",content=run())=>xml("p",`<w:pPr>${props}</w:pPr>${content}`).documentElement!
const read = paragraphReader(xml("styles",`
  <w:docDefaults>
    <w:pPrDefault><w:pPr><w:spacing w:after="200" w:line="360"/></w:pPr></w:pPrDefault>
    <w:rPrDefault><w:rPr><w:sz w:val="20"/></w:rPr></w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:styleId="Normal" w:default="1">
    <w:pPr><w:jc w:val="both"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Chapter">
    <w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/><w:keepNext/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="24"/></w:rPr>
  </w:style>
  <w:style w:type="character" w:styleId="Big"><w:rPr><w:sz w:val="32"/></w:rPr></w:style>
  <w:style w:type="character" w:styleId="Special"><w:basedOn w:val="Big"/><w:rPr><w:b/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Loop"><w:basedOn w:val="Loop"/></w:style>`))
const chapter = '<w:pStyle w:val="Chapter"/>'
const feature = (feature:Rule["feature"])=>({feature} as Rule)

test("T09 effective paragraph and run settings honor basedOn, defaults, direct overrides and false",()=>{
  const inherited = paragraph(chapter)
  const direct = paragraph(chapter+'<w:jc w:val="both"/><w:keepNext w:val="0"/><w:spacing w:before="120"/>',
    run('<w:rFonts w:ascii="Arial"/><w:sz w:val="24"/>'))
  for (const prop of ["alignment","spaceAfterPt","lineSpacing","fontFamily","fontSizePt"] as const) {
    expect(read(direct,feature(prop))).toBe(read(inherited,feature(prop)))
  }
  expect(read(inherited,feature("alignment"))).toBe("Justified")
  expect(read(inherited,feature("headingLevel"))).toBe("Heading 1")
  expect(read(inherited,feature("fontFamily"))).toBe("Arial")
  expect(read(inherited,feature("fontSizePt"))).toBe("12 pt")
  expect(read(inherited,feature("keepWithNext"))).toBe("On")
  expect(read(direct,feature("keepWithNext"))).toBe("Off")
  expect(read(direct,feature("spaceAfterPt"))).toBe("10 pt")
  expect(read(direct,feature("spaceBeforePt"))).toBe("6 pt")
  expect(read(direct,feature("lineSpacing"))).toBe("1.5×")
  expect(read(paragraph(),feature("fontSizePt"))).toBe("10 pt")
})

test("T09 character styles cascade and mixed runs compare against the actual saved formatting",()=>{
  const p = paragraph(chapter,run('<w:rStyle w:val="Special"/>')+run('<w:rStyle w:val="Special"/><w:sz w:val="24"/>'))
  expect(read(p,feature("bold"))).toBe("Off")
  expect(read(p,feature("fontSizePt"))).toBe("Mixed (12 pt, 16 pt)")
  const saved = p.cloneNode(true) as Element
  formatParagraph(saved,[{feature:"fontSizePt",value:12} as Rule])
  expect(read(saved,feature("fontSizePt"))).toBe("12 pt")
})

test("T09 default alignment, indent, caption run splits and hanging indents",()=>{
  const plain = paragraphReader(undefined)
  const p = paragraph("",run("","Tabela 2. Test"))
  expect(plain(p,feature("alignment"))).toBe("Left")
  expect(plain(p,feature("firstLineMm"))).toBe("0 mm")
  expect(plain(p,feature("captionParts"))).toBe("Number bold Off, title italic Off")
  const saved = p.cloneNode(true) as Element
  formatParagraph(saved,[{feature:"captionParts",value:{numberBold:true,titleItalic:true}} as Rule])
  expect(plain(saved,feature("captionParts"))).toBe("Number bold On, title italic On")
  expect(plain(paragraph('<w:ind w:hanging="720"/>'),feature("firstLineMm"))).toBe("-12.7 mm")
})

test("T09 incomplete, ambiguous or unsupported sources remain unverified",()=>{
  expect(read(paragraph('<w:pStyle w:val="Loop"/>'),feature("alignment"))).toBeUndefined()
  expect(read(paragraph('<w:pStyle w:val="Missing"/>'),feature("fontSizePt"))).toBeUndefined()
  expect(read(paragraph('<w:spacing w:afterAutospacing="1"/>'),feature("spaceAfterPt"))).toBeUndefined()
  expect(read(paragraph("",run('<w:rFonts w:asciiTheme="majorAscii"/>')),feature("fontFamily"))).toBeUndefined()
  expect(read(paragraph('<w:numPr/>'),feature("firstLineMm"))).toBeUndefined()
  expect(paragraphReader(undefined)(paragraph(),feature("fontSizePt"))).toBeUndefined()
})

test("T09 a first-line override replaces inherited hanging indentation while a side offset preserves it",()=>{
  const inherited = paragraphReader(xml("styles",`
    <w:style w:type="paragraph" w:styleId="Normal" w:default="1">
      <w:pPr><w:ind w:hanging="720"/></w:pPr>
    </w:style>`))
  const first = feature("firstLineMm")
  expect(inherited(paragraph('<w:ind w:left="360"/>'),first)).toBe("-12.7 mm")
  expect(inherited(paragraph('<w:ind w:firstLine="0"/>'),first)).toBe("0 mm")
})

test("T09 preserved superscript does not obscure a verified change in regular text",()=>{
  const plain = paragraphReader(undefined)
  const p = paragraph("",run('<w:sz w:val="22"/>','m')+run('<w:vertAlign w:val="superscript"/>','2'))
  const saved = p.cloneNode(true) as Element
  const size = {feature:"fontSizePt",value:14} as Rule
  formatParagraph(saved,[size])
  expect(plain(p,size)).toBe("11 pt")
  expect(plain(saved,size)).toBe("14 pt")
})
