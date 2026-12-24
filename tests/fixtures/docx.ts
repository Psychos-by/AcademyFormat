import { strToU8, zipSync } from "fflate"

// Synthetic Transitional OOXML. Only call these builders with trusted literal XML.
const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
const opc = "http://schemas.openxmlformats.org/package/2006"
const drawing = "http://schemas.openxmlformats.org/drawingml/2006"
const namespaces = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${office}"`
const run = (text: string, format = "") =>
  `<w:r>${format && `<w:rPr>${format}</w:rPr>`}<w:t>${text}</w:t></w:r>`
const p = (content: string, style = "") =>
  `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}${content}</w:p>`
const page = p('<w:r><w:br w:type="page"/></w:r>')
const reference = '<w:r><w:footnoteReference w:id="1"/></w:r>'
const field = (code: string, cached: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>` +
  `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(cached)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`

const existingToc = p(field('TOC \\o "1-3" \\h', "Wstęp 2"))
const thesis = [
  p(run("Akademia Badawcza"), "Title"), page,
  p(run("Streszczenie"), "Heading1"), p(run("Analiza wyników.")),
  p(run("Słowa kluczowe: pomiar, próba")),
  existingToc,
  p(run("Wstęp"), "Heading1"),
  p(run("Zażółć gęślą jaźń.", '<w:i/><w:sz w:val="22"/>') + run("Powierzchnia 2 m", '<w:sz w:val="22"/>') +
    run("2", '<w:vertAlign w:val="superscript"/>') + reference),
  p(run("1. Metoda", '<w:b/><w:sz w:val="32"/>')),
  '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>' + run("Pomiar") + '</w:p>',
  p(run("„Tekst próbny”"), "Quote"),
  p(run("Rysunek 1. Schemat"), "Caption"),
  p(run("Bibliografia"), "Heading1"),
  p(`<w:hyperlink r:id="link">${run("Źródło testowe")}</w:hyperlink>`),
].join("")

const grid = "<w:tblBorders>" + ["top", "left", "bottom", "right", "insideH", "insideV"]
  .map(side => `<w:${side} w:val="single" w:sz="8" w:color="000000"/>`).join("") + "</w:tblBorders>"
function table(rows: string[], columns = 3, borders = grid) {
  return `<w:tbl><w:tblPr><w:tblW w:w="${2880 * columns}" w:type="dxa"/>${borders}</w:tblPr>` +
    `<w:tblGrid>${'<w:gridCol w:w="2880"/>'.repeat(columns)}</w:tblGrid>${rows.join("")}</w:tbl>`
}
function cell(content: string, props = "", span = 1) {
  return `<w:tc><w:tcPr><w:tcW w:w="${2880 * span}" w:type="dxa"/>${props}</w:tcPr>${content}</w:tc>`
}
const row = (...cells: string[]) => `<w:tr>${cells.join("")}</w:tr>`
const label = (text: string) => cell(p(run(text)))
const header = row("<w:trPr><w:tblHeader/></w:trPr>", ...["Grupa", "Wynik", "Zmiana"].map(label))
const tables = [
  p(run("Tabela 1. Wyniki"), "Caption"),
  table([header, row(cell(p(run("Łódź", "<w:i/>"))), label("12,50"), label("-2,10")),
    row(label("Gdańsk"), cell("<w:p/>"), label("0,00"))]),
  "<w:p/>",
  table([row(cell(p(run("Wyjątek")), '<w:tcBorders><w:right w:val="double" w:sz="18"/></w:tcBorders>'),
    label("Druga kolumna"))], 2),
  "<w:p/>",
  table([header, ...Array.from({ length: 100 }, (_, i) =>
    row(label(`Pomiar ${i + 1}`), label("1,23"), label("0,00")))]),
  page, p(run("Strona tytułowa załącznika"), "Title"),
  table([row(label("Autor"), label("Jan Przykładowy"))], 2, ""),
].join("")

function graphic(id: number, kind: "chart" | "picture", content: string) {
  const uri = `${drawing}/${kind}`
  return p(`<w:r><w:drawing><wp:inline xmlns:wp="${drawing}/wordprocessingDrawing" xmlns:a="${drawing}/main">
    <wp:extent cx="1828800" cy="914400"/><wp:docPr id="${id}" name="${kind}"/>
    <a:graphic><a:graphicData uri="${uri}">${content}</a:graphicData></a:graphic>
    </wp:inline></w:drawing></w:r>`)
}

// A self-contained CSL item, with no reference to a real user library.
// Interoperability with the actual Zotero plugin remains a desktop test.
const citation = JSON.stringify({
  citationID: "synthetic",
  properties: { formattedCitation: "(Test, 2025)", plainCitation: "(Test, 2025)", noteIndex: 0 },
  citationItems: [{ id: 1, uris: ["http://zotero.org/users/local/EXAMPLE1/items/TEST1234"],
    itemData: { id: 1, type: "book", title: "Test", author: [{ family: "Test" }], issued: { "date-parts": [[2025]] } } }],
  schema: "https://github.com/citation-style-language/schema/raw/master/csl-citation.json",
})
const preservation = [
  table([row(cell(p(run("Połączone")), '<w:gridSpan w:val="2"/>', 2)),
    row(label("Opis"), cell(table([row(label("Wewnątrz"))], 1) + "<w:p/>"))], 2),
  p('<w:bookmarkStart w:id="1" w:name="Wynik"/>' + run("Wynik") + '<w:bookmarkEnd w:id="1"/>'),
  p(field("REF Wynik", "Wynik") + reference),
  graphic(1, "picture", `<pic:pic xmlns:pic="${drawing}/picture">
    <pic:nvPicPr><pic:cNvPr id="0" name="pixel.png"/><pic:cNvPicPr/></pic:nvPicPr>
    <pic:blipFill><a:blip r:embed="image"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
    <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="914400"/></a:xfrm>
    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`),
  graphic(2, "chart", `<c:chart xmlns:c="${drawing}/chart" r:id="chart"/>`),
  p('<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:r><m:t>x=2</m:t></m:r></m:oMath>'),
  p(field(`ADDIN ZOTERO_ITEM CSL_CITATION ${citation}`, "(Test, 2025)")),
  '<w:sectPr><w:footerReference w:type="default" r:id="footer"/><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/></w:sectPr>',
].join("")

const relationship = (id: string, type: string, target: string, external = false) =>
  `<Relationship Id="${id}" Type="${office}/${type}" Target="${target}"${external ? ' TargetMode="External"' : ""}/>`
const rels = (xml: string) => `<Relationships xmlns="${opc}/relationships">${xml}</Relationships>`
const mime = "application/vnd.openxmlformats-officedocument"

export function withoutToc() { return fixture("A",true) }

export function fixture(id: "A" | "B" | "C" | "AB", omitContents = false): Uint8Array {
  const files: Record<string, Uint8Array> = {}
  const links: string[] = []
  const types: string[] = []
  function part(path: string, xml: string, type: string, rel?: string) {
    files["word/" + path] = strToU8(xml)
    types.push(`<Override PartName="/word/${path}" ContentType="${mime}.${type}+xml"/>`)
    if (rel) links.push(relationship(rel, rel, path))
  }
  files["_rels/.rels"] = strToU8(rels(relationship("main", "officeDocument", "word/document.xml")))
  const body = p(run(`Próba ${id}`)) + { A: omitContents ? thesis.replace(existingToc,"") : thesis, AB: thesis + tables, B: tables, C: preservation }[id]
  part("document.xml", `<w:document ${namespaces}><w:body>${body}</w:body></w:document>`,
    "wordprocessingml.document.main")
  part("styles.xml", `<w:styles ${namespaces}>` +
    ["Normal", "Title", "Heading1", "Quote", "Caption"].map(name =>
      `<w:style w:type="paragraph" w:styleId="${name}"${name === "Normal" ? ' w:default="1"' : ""}>
       <w:name w:val="${name === "Heading1" ? "heading 1" : name}"/>
       ${name === "Heading1" ? '<w:pPr><w:outlineLvl w:val="0"/></w:pPr>' : ""}</w:style>`).join("") +
    "</w:styles>", "wordprocessingml.styles", "styles")
  if (id !== "B") {
    part("footnotes.xml", `<w:footnotes ${namespaces}>
      <w:footnote w:type="separator" w:id="-1">${p("<w:r><w:separator/></w:r>")}</w:footnote>
      <w:footnote w:type="continuationSeparator" w:id="0">${p("<w:r><w:continuationSeparator/></w:r>")}</w:footnote>
      <w:footnote w:id="1">${p("<w:r><w:footnoteRef/></w:r>" + run("Przypis."))}</w:footnote>
      </w:footnotes>`, "wordprocessingml.footnotes", "footnotes")
  }
  if (id === "A" || id === "AB") {
    links.push(relationship("link", "hyperlink", "https://example.org/", true))
    part("numbering.xml", `<w:numbering ${namespaces}>
      <w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/>
      <w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>
      <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
      "wordprocessingml.numbering", "numbering")
  }
  if (id === "C") {
    part("footer1.xml", `<w:ftr ${namespaces}>${p(field("PAGE", "1"))}</w:ftr>`, "wordprocessingml.footer", "footer")
    part("charts/chart1.xml", `<c:chartSpace xmlns:c="${drawing}/chart"><c:chart><c:plotArea>
      <c:pieChart><c:ser><c:idx val="0"/><c:order val="0"/><c:val><c:numLit>
      <c:ptCount val="2"/><c:pt idx="0"><c:v>2</c:v></c:pt><c:pt idx="1"><c:v>3</c:v></c:pt>
      </c:numLit></c:val></c:ser></c:pieChart></c:plotArea></c:chart></c:chartSpace>`,
      "drawingml.chart", "chart")
    links.push(relationship("image", "image", "media/pixel.png"))
    files["word/media/pixel.png"] = Uint8Array.from(atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="), c => c.charCodeAt(0))
  }
  files["word/_rels/document.xml.rels"] = strToU8(rels(links.join("")))
  files["[Content_Types].xml"] = strToU8(`<Types xmlns="${opc}/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>
    ${types.join("")}</Types>`)
  return zipSync(files, { mtime: new Date(2025, 0, 1) })
}
