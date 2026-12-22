import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { fixture } from "./docx.ts"

type Boundary = "missing"|"manual"|"before"|"section"|"ambiguous"|"single"

export function titleFixture(boundary:Boundary="missing",opening="Wstęp") {
  const pkg = unzipSync(fixture("B"))
  const doc = "word/document.xml"
  const run = (text:string) => '<w:r><w:t>'+text+'</w:t></w:r>'
  const p = (text:string) => '<w:p>'+run(text)+'</w:p>'
  const title = p("Analiza danych")
  const prose = p("Zażółć gęślą jaźń.")
  const gap = boundary==="manual" ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' :
    boundary==="section" ? '<w:p><w:pPr><w:sectPr><w:type w:val="nextPage"/></w:sectPr></w:pPr></w:p>' : '<w:p/>'
  const first = boundary==="before" ? '<w:pPr><w:pageBreakBefore/></w:pPr>' + run(opening) :
    boundary==="ambiguous" ? '<w:fldSimple w:instr="QUOTE &quot;Wstęp&quot;">'+run(opening)+'</w:fldSimple>' : run(opening)
  const body = boundary==="single" ? title+prose :
    p("Akademia Badawcza")+p("Jan Przykładowy")+p("Praca magisterska")+title+p("Warszawa 2026")+
    gap+(opening ? '<w:p>'+first+'</w:p>' : '')+prose
  pkg[doc] = strToU8(strFromU8(pkg[doc]!).replace(/<w:body>.*<\/w:body>/s,
    "<w:body>"+body+"<w:sectPr/></w:body>"))
  return zipSync(pkg,{mtime:new Date(2025,0,1)})
}
