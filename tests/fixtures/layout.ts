import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { plan } from "@academy/core"
import { docxCapabilities, openManuscript } from "@academy/docx"
import { expandRoleRules } from "@academy/instructions"
import { fixture } from "./docx.ts"

// A variant with a true title section, inherited body settings and a manual subheading.
export function layoutFixture() {
  const pkg = unzipSync(fixture("A"))
  const doc = "word/document.xml"
  const styles = "word/styles.xml"
  pkg[doc] = strToU8(strFromU8(pkg[doc]!)
    .replace('<w:p><w:r><w:br w:type="page"/></w:r></w:p>',
      '<w:p><w:pPr><w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:pPr></w:p>')
    .replace('<w:p><w:r><w:t>Analiza wyników.', '<w:p><w:pPr><w:pStyle w:val="Prose"/></w:pPr><w:r><w:t>Analiza wyników.')
    .replace('<w:p><w:pPr><w:numPr>', '<w:p><w:r><w:t>1.1. Dane</w:t></w:r></w:p><w:p><w:pPr><w:numPr>'))
  pkg[styles] = strToU8(strFromU8(pkg[styles]!).replace("</w:styles>",
    '<w:style w:type="paragraph" w:styleId="Prose"><w:name w:val="Prose"/><w:basedOn w:val="Normal"/>' +
    '<w:pPr><w:keepNext/><w:spacing w:after="360"/></w:pPr><w:rPr><w:sz w:val="18"/></w:rPr></w:style></w:styles>'))
  return zipSync(pkg,{mtime:new Date(2025,0,1)})
}

export async function layoutExample() {
  const input = layoutFixture()
  const manuscript = await openManuscript(input)
  const roles = new Map([
    ["Akademia Badawcza","titlePage"],["Streszczenie","abstract"],["Analiza wyników.","body"],
    ["Wstęp","heading1"],["1. Metoda","heading2"],["1.1. Dane","heading3"],
    ["Pomiar","list"],["Bibliografia","bibliography"],
  ])
  const assignments = manuscript.blocks.map(({id,kind},i) => {
    const text = manuscript.details[i]!.text ?? ""
    const role = kind === "section" ? "section" : text.startsWith("Zażółć") ? "body" : roles.get(text) ?? "unknown"
    return {id,role}
  })
  const templates: unknown[] = []
  function apply(target:string, settings:Record<string,unknown>) {
    for (const [feature,value] of Object.entries(settings)) {
      const n = templates.length + 1
      templates.push({target,feature,value,ruleId:"guide-"+n,
        source:{kind:"guide",sourceId:"demo",blockId:"line-"+n}})
    }
  }
  apply("section",{paperSize:"A4",marginLeftMm:30,marginRightMm:20,marginTopMm:25,marginBottomMm:25,
    headerDistanceMm:12.7,footerDistanceMm:12.7,gutterMm:0})
  apply("body",{fontFamily:"Liberation Serif",fontSizePt:12,alignment:"justify",spaceAfterPt:0,
    lineSpacing:{mode:"multiple",value:1.5},firstLineMm:12.7,keepWithNext:false,widowControl:true})
  for (const level of [1,2,3]) apply("heading"+level,{headingLevel:level,fontSizePt:18-level*2,
    bold:true,color:"153960",keepTogether:true,keepWithNext:true,spaceBeforePt:12,spaceAfterPt:6})
  apply("heading1",{pageBreakBefore:true})
  apply("list",{leftIndentMm:12.7,firstLineMm:-6.35})
  const {rules,skipped} = expandRoleRules(templates,manuscript.blocks,assignments)
  const ops = plan({schemaVersion:1,documentId:manuscript.documentId,blocks:manuscript.blocks,
    assignments,rules,conflicts:[],capabilities:docxCapabilities})
  return {input,manuscript,assignments,ops,skipped,output:await manuscript.revise(ops)}
}
