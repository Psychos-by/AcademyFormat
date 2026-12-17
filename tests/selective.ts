// P02 only. Trusted generated packages with a fixed namespace prefix and known layout.
import { DOMParser, XMLSerializer, onErrorStopParsing } from "@xmldom/xmldom"
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"

const word = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
const main = "word/document.xml"

export function selective(input: Uint8Array, mode: "noop" | "font" | "minimal") {
  const parts = unzipSync(input)
  if (mode === "noop") return zipSync(parts)

  const doc = new DOMParser({ onError: onErrorStopParsing })
    .parseFromString(strFromU8(parts[main]!), "application/xml")
  const make = (name: string) => doc.createElementNS(word, "w:" + name)
  if (mode === "font") {
    const run = doc.getElementsByTagNameNS(word, "r")[0]!
    if (run.getElementsByTagNameNS(word, "rPr").length) throw Error("Unexpected formatted run")
    const font = make("rFonts")
    for (const attr of ["ascii", "hAnsi"]) font.setAttributeNS(word, "w:" + attr, "Arial")
    const props = make("rPr")
    props.appendChild(font)
    run.insertBefore(props, run.firstChild)
  } else {
    const table = doc.getElementsByTagNameNS(word, "tbl")[0]!
    const borders = table.getElementsByTagNameNS(word, "tblBorders")[0]!
    const header = table.getElementsByTagNameNS(word, "tr")[0]!
    if (!header.getElementsByTagNameNS(word, "tblHeader").length ||
        table.getElementsByTagNameNS(word, "tcBorders").length) throw Error("Expected plain grid")
    for (const side of ["left", "right", "insideH", "insideV"]) {
      borders.getElementsByTagNameNS(word, side)[0]!.setAttributeNS(word, "w:val", "nil")
    }
    const separator = borders.getElementsByTagNameNS(word, "bottom")[0]!
    for (const props of Array.from(header.getElementsByTagNameNS(word, "tcPr"))) {
      const cellBorders = make("tcBorders")
      cellBorders.appendChild(separator.cloneNode(true))
      props.appendChild(cellBorders)
    }
  }
  parts[main] = strToU8(new XMLSerializer().serializeToString(doc))
  return zipSync(parts)
}
