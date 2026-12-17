import type { Rule } from "@academy/core"
import type { Element } from "@xmldom/xmldom"
import { W } from "./package.ts"

// Sequence positions in CT_PPr and CT_RPr. Only insert new properties, never
// reorder unrelated nodes (which can include tracked changes and extensions).
const paragraphOrder = [
  "pStyle","keepNext","keepLines","pageBreakBefore","framePr","widowControl","numPr",
  "suppressLineNumbers","pBdr","shd","tabs","suppressAutoHyphens","kinsoku","wordWrap",
  "overflowPunct","topLinePunct","autoSpaceDE","autoSpaceDN","bidi","adjustRightInd",
  "snapToGrid","spacing","ind","contextualSpacing","mirrorIndents","suppressOverlap",
  "jc","textDirection","textAlignment","textboxTightWrap","outlineLvl","divId","cnfStyle",
  "rPr","sectPr","pPrChange",
]
const runOrder = [
  "rStyle","rFonts","b","bCs","i","iCs","caps","smallCaps","strike","dstrike",
  "outline","shadow","emboss","imprint","noProof","snapToGrid","vanish","webHidden",
  "color","spacing","w","kern","position","sz","szCs","highlight","u","effect","bdr",
  "shd","fitText","vertAlign","rtl","cs","em","lang","eastAsianLayout","specVanish",
  "oMath","rPrChange",
]

function children(parent: Element) {
  return Array.from(parent.childNodes).filter((node): node is Element =>
    node.nodeType === 1 && node.namespaceURI === W)
}

function property(parent: Element, name: string, order?: readonly string[]) {
  const elements = children(parent)
  const existing = elements.filter(el => el.localName === name)
  if (existing.length > 1) throw Error("Ambiguous cell formatting")
  if (existing[0]) return existing[0]
  const next = order ? elements.find(el => order.indexOf(el.localName!) > order.indexOf(name))
    : parent.firstChild
  const created = parent.ownerDocument!.createElementNS(W, (parent.prefix || "w") + ":" + name)
  parent.insertBefore(created, next ?? null)
  return created
}

function set(el: Element, name: string, value: string | number) {
  el.setAttributeNS(W, (el.prefix || "w") + ":" + name, String(value))
}

function font(props: Element, rule: Rule) {
  if (rule.feature === "fontFamily") {
    const fonts = property(props, "rFonts", runOrder)
    for (const attr of ["asciiTheme", "hAnsiTheme", "eastAsiaTheme", "cstheme"])
      fonts.removeAttributeNS(W, attr)
    for (const attr of ["ascii", "hAnsi", "eastAsia", "cs"]) set(fonts, attr, rule.value)
  } else if (rule.feature === "fontSizePt") {
    for (const name of ["sz","szCs"])
      set(property(props, name, runOrder), "val", Math.round(rule.value * 2))
  }
}

function formatParagraph(p: Element, rules: readonly Rule[]) {
  const props = property(p, "pPr")
  const para = (name: string) => property(props, name, paragraphOrder)
  for (const rule of rules) {
    switch (rule.feature) {
      case "fontFamily":
      case "fontSizePt": {
        // The paragraph mark supplies defaults for empty cells. Avoid writing
        // inside drawing text boxes, equation runs or tracked property history.
        font(para("rPr"), rule)
        for (const run of Array.from(p.getElementsByTagNameNS(W,"r"))) {
          if (!children(run).some(el => el.localName === "t")) continue
          let node = run.parentNode
          while (node && node !== p && node.namespaceURI === W &&
            ["hyperlink","fldSimple","smartTag","ins","sdtContent","sdt"].includes(node.localName!)) {
            node = node.parentNode
          }
          if (node === p) font(property(run,"rPr"), rule)
        }
        break
      }
      case "alignment":
        set(para("jc"), "val", rule.value === "justify" ? "both" : rule.value)
        break
      case "spaceBeforePt":
      case "spaceAfterPt": {
        const side = rule.feature === "spaceBeforePt" ? "before" : "after"
        const spacing = para("spacing")
        spacing.removeAttributeNS(W, side + "Lines")
        set(spacing, side + "Autospacing", 0)
        set(spacing, side, Math.round(rule.value * 20))
        set(para("contextualSpacing"), "val", 0)
        break
      }
      case "lineSpacing": {
        const { mode, value } = rule.value
        const spacing = para("spacing")
        set(para("snapToGrid"), "val", 0)
        set(spacing, "lineRule", mode === "multiple" ? "auto" : mode)
        set(spacing, "line", Math.round(value * (mode === "multiple" ? 240 : 20)))
        break
      }
      default: throw Error("Unsupported cell rule")
    }
  }
}

export function formatCell(cell: Element, rules: readonly Rule[]): void {
  if (!rules.length) return
  const paragraphs = children(cell).filter(child => child.localName === "p")
  if (cell.namespaceURI !== W || cell.localName !== "tc" || !paragraphs.length ||
      cell.getElementsByTagNameNS(W,"tbl").length ||
      paragraphs.length !== cell.getElementsByTagNameNS(W,"p").length)
    throw Error("Unsupported cell structure")
  for (const p of paragraphs) formatParagraph(p,rules)
}
