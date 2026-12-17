import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { PDFDocument } from "pdf-lib"
import { fixture } from "./docx.ts"

export function rulesTable() {
  const pkg = unzipSync(fixture("B"))
  const xml = strFromU8(pkg["word/document.xml"]!)
  const rows = [["Element", "Reguła"], ["Treść", "Arial 12 pkt"]]
  const table = rows.map(row => "<w:tr>" + row.map(value =>
    '<w:tc><w:p><w:r><w:t>' + value + '</w:t></w:r></w:p></w:tc>').join("") + "</w:tr>").join("")
  pkg["word/document.xml"] = strToU8(xml.replace(/<w:body>.*<\/w:body>/s,
    '<w:body><w:tbl><w:tblGrid><w:gridCol/><w:gridCol/></w:tblGrid>' + table + '</w:tbl></w:body>'))
  return zipSync(pkg)
}

export async function guidePdf(...pages: ("scan" | "blank" | "font" | "spacing")[]) {
  const pdf = await PDFDocument.create()
  for (const kind of pages) {
    const page = pdf.addPage()
    if (kind === "scan") {
      const png = unzipSync(fixture("C"))["word/media/pixel.png"]!
      page.drawImage(await pdf.embedPng(png), { x: 50, y: 50, width: 400, height: 600 })
    } else if (kind !== "blank") {
      page.drawText(kind === "font" ? "Body text: Arial 11 pt" : "Spacing: 12 pt", { x: 50, y: 700 })
    }
  }
  return pdf.save()
}

export const polishGuide = strToU8("\uFEFFZażółć gęślą jaźń.\r\n\r\nOdstęp 6 pkt.")
export const conflictingNote = "Odstęp 8 pkt."
export const rtfGuide = strToU8("{\\rtf1 Unsupported}")
export const brokenPdf = strToU8("%PDF-1.7\ntruncated")
