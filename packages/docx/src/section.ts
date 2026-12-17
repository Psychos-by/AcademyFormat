import type { Rule } from "@academy/core"
import type { Element } from "@xmldom/xmldom"
import { W } from "./package.ts"

const twips = (mm: number) => Math.round(mm * 14400 / 254)
const paper = {
  A4: [twips(210),twips(297)],
  A5: [twips(148),twips(210)],
  Letter: [12240,15840],
  Legal: [12240,20160],
} as const
const marginKeys = {
  marginTopMm: "top", marginBottomMm: "bottom", marginLeftMm: "left", marginRightMm: "right",
  headerDistanceMm: "header", footerDistanceMm: "footer", gutterMm: "gutter",
} as const
// CT_PageMar requires all seven attributes when creating the element.
const defaults = { top:1440, right:1440, bottom:1440, left:1440, header:720, footer:720, gutter:0 }

function length(el: Element | undefined, key: string, fallback: number) {
  const raw = el?.getAttributeNS(W,key)
  if (raw == null) return fallback
  if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) ||
      (Number(raw) < 0 && key !== "top" && key !== "bottom"))
    throw Error("Unsupported section measurement")
  return Number(raw)
}

export function formatSection(section: Element, rules: readonly Rule[]) {
  if (section.namespaceURI !== W || section.localName !== "sectPr") throw Error("Expected section")
  if (!rules.length) return
  const children = Array.from(section.childNodes).filter((n): n is Element => n.nodeType === 1 && n.namespaceURI === W)
  function one(name: string) {
    const found = children.filter(n => n.localName === name)
    if (found.length > 1) throw Error("Ambiguous page layout")
    return found[0]
  }
  const size = one("pgSz")
  const margins = one("pgMar")
  const requested = new Set<string>()
  const updated = new Map<string,number>()
  let sheet: keyof typeof paper | undefined
  let orientation: "portrait" | "landscape" | undefined
  for (const rule of rules) {
    if (requested.has(rule.feature)) throw Error("Duplicate section rule")
    requested.add(rule.feature)
    if (rule.feature === "paperSize") sheet = rule.value
    else if (rule.feature === "orientation") orientation = rule.value
    else if (Object.hasOwn(marginKeys,rule.feature) && typeof rule.value === "number") {
      updated.set(marginKeys[rule.feature as keyof typeof marginKeys],twips(rule.value))
    } else throw Error("Unsupported section rule")
  }

  const w = length(size,"w",paper.Letter[0])
  const h = length(size,"h",paper.Letter[1])
  const oldOrientation = size?.getAttributeNS(W,"orient")
  if (oldOrientation != null && !["portrait","landscape"].includes(oldOrientation))
    throw Error("Unsupported page orientation")
  const landscape = (orientation ?? oldOrientation ?? (w > h ? "landscape" : "portrait")) === "landscape"
  const [short,long] = sheet ? paper[sheet] : [Math.min(w,h),Math.max(w,h)]
  const width = landscape ? long : short
  const height = landscape ? short : long
  const margin = (key: keyof typeof defaults) => updated.get(key) ?? length(margins,key,defaults[key])
  if (margin("left")+margin("right")+margin("gutter") >= width ||
      Math.abs(margin("top"))+Math.abs(margin("bottom")) >= height ||
      margin("header")+margin("footer") >= height) throw Error("Impossible section geometry")

  const prefix = section.prefix || "w"
  function insert(name: string) {
    const before = ["headerReference","footerReference","footnotePr","endnotePr","type"]
    if (name === "pgMar") before.push("pgSz")
    const node = section.ownerDocument!.createElementNS(W,prefix+":"+name)
    section.insertBefore(node,children.find(n => !before.includes(n.localName!)) ?? null)
    return node
  }
  if (sheet || orientation) {
    const node = size ?? insert("pgSz")
    node.setAttributeNS(W,prefix+":w",String(width))
    node.setAttributeNS(W,prefix+":h",String(height))
    if (orientation || landscape) node.setAttributeNS(W,prefix+":orient",landscape ? "landscape" : "portrait")
    if (sheet) node.removeAttributeNS(W,"code")
  }
  if (updated.size) {
    const node = margins ?? insert("pgMar")
    for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
      if (updated.has(key) || !node.hasAttributeNS(W,key))
        node.setAttributeNS(W,prefix+":"+key,String(margin(key)))
    }
  }
}
