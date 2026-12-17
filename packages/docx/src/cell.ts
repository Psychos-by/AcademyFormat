import type { Rule } from "@academy/core"
import type { Element } from "@xmldom/xmldom"
import { W } from "./package.ts"
import { formatCellParagraph } from "./paragraph.ts"

export function formatCell(cell: Element, rules: readonly Rule[]): void {
  if (!rules.length) return
  const paragraphs = Array.from(cell.childNodes).filter((child): child is Element =>
    child.nodeType === 1 && child.namespaceURI === W && child.localName === "p")
  if (cell.namespaceURI !== W || cell.localName !== "tc" || !paragraphs.length ||
      cell.getElementsByTagNameNS(W,"tbl").length ||
      paragraphs.length !== cell.getElementsByTagNameNS(W,"p").length)
    throw Error("Unsupported cell structure")
  for (const p of paragraphs) formatCellParagraph(p,rules)
}
