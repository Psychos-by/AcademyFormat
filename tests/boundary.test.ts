import { DOMParser } from "@xmldom/xmldom"
import { expect, test } from "vitest"
import { boundaryReader } from "../packages/docx/src/boundary.ts"
import { W } from "../packages/docx/src/package.ts"

const xml = (content:string)=>new DOMParser().parseFromString(content,"application/xml")
const p = (content:string)=>"<w:p>"+content+"</w:p>"
const props = (content:string)=>"<w:pPr>"+content+"</w:pPr>"
const page = '<w:r><w:br w:type="page"/></w:r>'
const before = '<w:pageBreakBefore/>'
const text = '<w:r><w:t>Text</w:t></w:r>'
const style = '<w:pStyle w:val="Child"/>'
const styles = xml(`<w:styles xmlns:w="${W}">
  <w:style w:styleId="Base"><w:pPr><w:pageBreakBefore/></w:pPr></w:style>
  <w:style w:styleId="Child"><w:basedOn w:val="Base"/></w:style>
</w:styles>`)

function boundary(prefix:string, opening=text, suffix="") {
  const doc = xml(`<w:body xmlns:w="${W}">${prefix}
    <w:p id="opening">${opening}</w:p>${suffix}</w:body>`)
  return boundaryReader(styles)(doc.getElementById("opening")!)
}

test("T02 only page breaks between the final title text and the opening count",()=>{
  expect(boundary(p(text)+p(page)+p(""))).toBe("manual")
  expect(boundary(p(text+page))).toBe("manual")
  expect(boundary(p(text),page+text)).toBe("manual")
  expect(boundary(p(page+text),text+page)).toBe("missing")
  expect(boundary(p(text)+p(props(before)))).toBe("manual")
  expect(boundary(p(props(before)+text))).toBe("missing")
  expect(boundary(p(text)+p("<w:r><w:lastRenderedPageBreak/></w:r>"))).toBe("missing")
})

test("T02 direct paragraph overrides take precedence over inherited pagination",()=>{
  expect(boundary(p(text),props(before)+text)).toBe("before")
  expect(boundary(p(text),props(style)+text)).toBe("before")
  expect(boundary(p(text),props(style+'<w:pageBreakBefore w:val="0"/>')+text)).toBe("missing")
  expect(boundary(p(text),props('<w:pStyle w:val="Unknown"/>')+text)).toBe("unsafe")
})

test("T02 the following section determines whether a section break separates pages",()=>{
  const section = (type:string)=>`<w:sectPr><w:type w:val="${type}"/></w:sectPr>`
  const title = p(props(section("nextPage"))+text)
  expect(boundary(title)).toBe("manual")
  expect(boundary(title,text,"<w:sectPr/>")).toBe("manual")
  expect(boundary(title,text,section("continuous"))).toBe("unsafe")
  expect(boundary(title,text,p(props(section("oddPage")))+section("continuous"))).toBe("manual")
})
