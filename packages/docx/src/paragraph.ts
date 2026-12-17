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
  if (existing.length > 1) throw Error("Ambiguous paragraph formatting")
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
  } else if (rule.feature === "color") {
    const color = property(props,"color",runOrder)
    for (const key of ["themeColor","themeTint","themeShade"]) color.removeAttributeNS(W,key)
    set(color,"val",rule.value.toUpperCase())
  } else if (rule.feature === "underline") {
    set(property(props,"u",runOrder),"val",rule.value ? "single" : "none")
  } else if (rule.feature === "bold" || rule.feature === "italic") {
    const names = rule.feature === "bold" ? ["b","bCs"] : ["i","iCs"]
    for (const name of names) set(property(props,name,runOrder),"val",Number(rule.value))
  }
}

function textRuns(p: Element, inCell: boolean) {
  let depth = 0
  return Array.from(p.getElementsByTagNameNS(W,"r")).filter(run => {
    let node = run.parentNode
    const wrappers = inCell ? ["hyperlink","fldSimple","smartTag","ins","sdtContent","sdt"]
      : ["smartTag","ins","sdtContent","sdt"]
    while (node && node !== p && node.namespaceURI === W && wrappers.includes(node.localName!)) {
      node = node.parentNode
    }
    if (node !== p) return false
    const content = children(run)
    if (!inCell) {
      // The inspector protects multi-paragraph fields. Keep even cached results
      // and field boundaries immutable when formatting an isolated paragraph.
      const fields = content.filter(el => el.localName === "fldChar")
      for (const field of fields) {
        const type = field.getAttributeNS(W,"fldCharType")
        if (type === "begin") depth++
        if (type === "end") depth--
        if (depth < 0) throw Error("Incomplete field")
      }
      if (fields.length || depth || content.some(el => el.localName === "instrText")) return false
      const props = content.find(el => el.localName === "rPr")
      if (props && children(props).some(el => el.localName === "vertAlign" &&
          el.getAttributeNS(W,"val") !== "baseline")) return false
    }
    return content.some(el => el.localName === "t")
  })
}

function indent(ind: Element, feature: "firstLineMm"|"leftIndentMm"|"rightIndentMm", mm: number) {
  const twips = Math.round(mm * 1440 / 25.4)
  if (feature === "firstLineMm") {
    for (const name of ["firstLine","hanging","firstLineChars","hangingChars"]) ind.removeAttributeNS(W,name)
    set(ind,mm < 0 ? "hanging" : "firstLine",Math.abs(twips))
  } else {
    const [side,alias] = feature === "leftIndentMm" ? ["left","start"] : ["right","end"]
    for (const name of [alias,alias + "Chars",side + "Chars"]) ind.removeAttributeNS(W,name)
    set(ind,side,twips)
  }
}

const cellFeatures = new Set(["fontFamily","fontSizePt","alignment","spaceBeforePt","spaceAfterPt","lineSpacing"])

export function formatCellParagraph(p: Element, rules: readonly Rule[]) {
  if (rules.some(rule => !cellFeatures.has(rule.feature))) throw Error("Unsupported cell rule")
  apply(p,rules,true)
}

export function formatParagraph(p: Element, rules: readonly Rule[], headingStyleId?: string) {
  apply(p,rules,false,headingStyleId)
}

function apply(p: Element, rules: readonly Rule[], inCell: boolean, headingStyleId?: string) {
  if (!rules.length) return
  if (p.namespaceURI !== W || p.localName !== "p") throw Error("Expected paragraph")
  const props = property(p,"pPr")
  const para = (name: string) => property(props,name,paragraphOrder)
  let runs: Element[] | undefined
  for (const rule of rules) {
    switch (rule.feature) {
      case "headingLevel":
        if (!headingStyleId) throw Error("Missing heading style")
        set(para("pStyle"),"val",headingStyleId)
        set(para("outlineLvl"),"val",rule.value - 1)
        break
      case "keepTogether":
      case "keepWithNext":
      case "widowControl":
      case "pageBreakBefore": {
        const tag = {keepTogether:"keepLines",keepWithNext:"keepNext",
          widowControl:"widowControl",pageBreakBefore:"pageBreakBefore"}[rule.feature]
        set(para(tag),"val",Number(rule.value))
        break
      }
      case "firstLineMm":
      case "leftIndentMm":
      case "rightIndentMm":
        indent(para("ind"),rule.feature,rule.value)
        break
      case "fontFamily":
      case "fontSizePt":
      case "color":
      case "bold":
      case "italic":
      case "underline":
        runs ??= textRuns(p,inCell)
        font(para("rPr"),rule)
        for (const run of runs) font(property(run,"rPr"),rule)
        break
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
      default: throw Error("Unsupported paragraph rule")
    }
  }
}
