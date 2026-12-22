import type { Rule } from "@academy/core"
import type { Document, Element } from "@xmldom/xmldom"
import { captionBoundary, textRuns } from "./paragraph.ts"
import { W } from "./package.ts"

type Layers = (Element | undefined)[]
const attr = (node:Element | undefined, key="val") => node?.getAttributeNS(W,key) ?? undefined
const enabled = (value:string | undefined) => ["1","true","on"].includes(value ?? "1")
const onOff = (value:boolean) => value ? "On" : "Off"
function measure(raw:string | undefined, scale:number, unit:string) {
  if (!raw || !/^-?\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) return undefined
  return Number((Number(raw)*scale).toFixed(unit===" mm" ? 2 : 4))+unit
}

function mixed(values:Set<string>) {
  const sorted = [...values].sort()
  if (sorted.length>4) return undefined
  return sorted.length>1 ? "Mixed ("+sorted.join(", ")+")" : sorted[0]
}

// Readers are scoped to one immutable DOCX. Compare the rendered text runs,
// not the paragraph mark's rPr, which can differ from every visible run.
export function paragraphReader(styles:Document | undefined) {
  const children = new WeakMap<Element,Map<string,Element>>()
  function child(node:Element | undefined, name:string) {
    if (!node) return
    let props = children.get(node)
    if (!props) {
      props = new Map()
      for (const n of Array.from(node.childNodes)) {
        if (n.nodeType===1 && n.namespaceURI===W) props.set(n.localName!,n as Element)
      }
      children.set(node,props)
    }
    return props.get(name)
  }
  const defaults = child(styles?.documentElement ?? undefined,"docDefaults")
  const defaultP = child(child(defaults,"pPrDefault"),"pPr")
  const defaultR = child(child(defaults,"rPrDefault"),"rPr")
  const byId = new Map<string,Element | undefined>()
  const fallback = new Map<string,string>()
  for (const style of Array.from(styles?.getElementsByTagNameNS(W,"style") ?? [])) {
    const id = attr(style,"styleId")
    if (!id) continue
    byId.set(id,byId.has(id) ? undefined : style)
    if (enabled(attr(style,"default") ?? "0")) fallback.set(attr(style,"type") ?? "paragraph",id)
  }
  const chains = new Map<string,Element[]>()
  function chain(type:"paragraph"|"character",id=fallback.get(type)) {
    if (!id) return []
    const key = type+":"+id
    const saved = chains.get(key)
    if (saved) return saved
    const path:Element[] = []
    let ref:string | undefined = id
    while (ref) {
      const current = byId.get(ref)
      if (!current || (attr(current,"type") ?? "paragraph")!==type || path.length>=32 || path.includes(current)) return
      path.push(current)
      ref = attr(child(current,"basedOn"))
    }
    chains.set(key,path)
    return path
  }

  function runValue(run:Element, base:Layers, feature:Rule["feature"], text:string) {
    const direct = child(run,"rPr")
    const style = chain("character",attr(child(direct,"rStyle")))
    if (!style) return
    const layers = [direct,...style.map(s=>child(s,"rPr")),...base]
    const first = (tag:string)=>layers.map(l=>child(l,tag)).find(Boolean)
    if (first("cs") || first("rtl")) return
    if (feature==="bold" || feature==="italic") {
      const tag = feature==="bold" ? "b" : "i"
      // Style-level toggles invert inherited styling. A direct setting is absolute.
      const explicit = child(direct,tag)
      if (explicit) return onOff(enabled(attr(explicit)))
      let value = false
      for (const layer of layers.slice(1)) {
        const flag = child(layer,tag)
        if (flag && enabled(attr(flag))) value = !value
      }
      return onOff(value)
    }
    if (feature==="underline") {
      const val = attr(first("u"))
      if (val && val.length>32) return
      return !val || val==="none" ? "Off" : val==="single" ? "On" : val
    }
    if (feature==="color") {
      const node = first("color")
      const val = attr(node)
      if (val && /^[0-9A-F]{6}$/i.test(val) && !attr(node,"themeColor")) return "#"+val.toUpperCase()
    }
    if (feature==="fontSizePt") return measure(attr(first("sz")),0.5," pt")
    if (feature==="fontFamily") {
      // Only resolve plain Latin fonts. Theme names require a separate theme part.
      if (/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(text)) return
      function font(slot:"ascii"|"hAnsi") {
        for (const layer of layers) {
          const fonts = child(layer,"rFonts")
          if (attr(fonts,slot+"Theme")) return
          const family = attr(fonts,slot)
          if (family) return family.length<=128 ? family : undefined
        }
      }
      const ascii = font("ascii")
      const high = font("hAnsi")
      if (!/[^\x00-\x7f]/.test(text)) return ascii
      if (!/[\x21-\x7e]/.test(text) || ascii===high) return high
    }
    return undefined
  }

  function typography(p:Element,base:Layers,feature:Rule["feature"]) {
    const runs = textRuns(p,p.parentNode?.localName==="tc")
    if (runs.length>4096) return
    const texts = runs.map(run=>Array.from(run.getElementsByTagNameNS(W,"t")).map(n=>n.textContent).join(""))
    const boundary = feature==="captionParts" ? captionBoundary(texts.join("")) : undefined
    if (feature==="captionParts" && !boundary) return
    const values = new Set<string>()
    const title = new Set<string>()
    let offset = 0
    for (const [i,run] of runs.entries()) {
      const text = texts[i]!
      if (!text.length) continue
      if (!boundary || offset<boundary) {
        const value = runValue(run,base,boundary ? "bold" : feature,text)
        if (!value) return
        values.add(value)
        if (values.size>4) return
      }
      offset += text.length
      if (boundary && offset>boundary) {
        const value = runValue(run,base,"italic",text)
        if (!value) return
        title.add(value)
      }
    }
    if (boundary) return "Number bold "+mixed(values)+", title italic "+mixed(title)
    return mixed(values)
  }

  return function read(p:Element,rule:Pick<Rule,"feature">):string | undefined {
    if (p.namespaceURI!==W || p.localName!=="p") return
    const direct = child(p,"pPr")
    const styles = chain("paragraph",attr(child(direct,"pStyle")))
    if (!styles) return
    const layers = [direct,...styles.map(s=>child(s,"pPr")),defaultP]
    const first = (tag:string)=>layers.map(l=>child(l,tag)).find(Boolean)
    const setting = (tag:string, key:string) => layers.map(l=>attr(child(l,tag),key)).find(v=>v!==undefined)
    const flag = (tag:string,fallback=false) => {
      const node = first(tag)
      return node ? enabled(attr(node)) : fallback
    }
    const feature = rule.feature
    switch (feature) {
      case "headingLevel": {
        const level = Number(attr(first("outlineLvl")) ?? 9)
        if (level===9) return "Body text"
        if (Number.isInteger(level) && level>=0 && level<9) return "Heading "+(level+1)
        return
      }
      case "alignment": {
        if (flag("bidi") || first("numPr")) return
        const value = attr(first("jc")) ?? "left"
        switch (value) {
          case "start": case "left": return "Left"
          case "end": case "right": return "Right"
          case "center": return "Centered"
          case "both": return "Justified"
          case "distribute": return "Distributed"
          default: return
        }
      }
      case "keepTogether": return onOff(flag("keepLines"))
      case "keepWithNext": return onOff(flag("keepNext"))
      case "widowControl": return onOff(flag("widowControl",true))
      case "pageBreakBefore": return onOff(flag("pageBreakBefore"))
      case "spaceBeforePt": case "spaceAfterPt": {
        const side = feature==="spaceBeforePt" ? "before" : "after"
        if (enabled(setting("spacing",side+"Autospacing") ?? "0") ||
            setting("spacing",side+"Lines") || flag("contextualSpacing")) return
        return measure(setting("spacing",side) ?? "0",1/20," pt")
      }
      case "lineSpacing": {
        const mode = setting("spacing","lineRule") ?? "auto"
        const line = setting("spacing","line")
        if (mode==="auto") return measure(line ?? "240",1/240,"×")
        const pt = measure(line,1/20," pt")
        if (pt && (mode==="exact" || mode==="atLeast")) return (mode==="exact" ? "Exactly " : "At least ")+pt
        return
      }
      case "firstLineMm": case "leftIndentMm": case "rightIndentMm": {
        if (first("numPr") || flag("bidi") || flag("mirrorIndents")) return
        const key = feature==="firstLineMm" ? "firstLine" : feature==="leftIndentMm" ? "left" : "right"
        const alias = key==="firstLine" ? "hanging" : key==="left" ? "start" : "end"
        // A direct first-line setting replaces an inherited hanging indent
        // (and vice versa), but a direct side indent leaves both alone.
        for (const layer of layers) {
          const ind = child(layer,"ind")
          if (attr(ind,key+"Chars") || attr(ind,alias+"Chars")) return
          const alternate = attr(ind,alias)
          const value = alternate ?? attr(ind,key)
          if (value!==undefined) {
            const sign = key==="firstLine" && alternate!==undefined ? -1 : 1
            return measure(value,sign*25.4/1440," mm")
          }
        }
        return "0 mm"
      }
      case "fontFamily": case "fontSizePt": case "color": case "italic":
      case "bold": case "underline": case "captionParts":
        return typography(p,[...styles.map(s=>child(s,"rPr")),defaultR],feature)
      default: return
    }
  }
}
