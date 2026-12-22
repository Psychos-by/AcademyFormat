import type { Document, Element } from "@xmldom/xmldom"
import { paragraphReader } from "./compareParagraph.ts"
import { W } from "./package.ts"

function child(parent:Element | undefined, name:string) {
  return Array.from(parent?.childNodes ?? []).find(n =>
    n.namespaceURI===W && n.localName===name) as Element | undefined
}

function sibling(node:Element, direction:"nextSibling"|"previousSibling") {
  for (let n=node[direction]; n; n=n[direction]) {
    if (n.nodeType===1) return n as Element
  }
  return null
}

// The preceding sectPr closes the title section. The following section's
// properties, stored at its end, determine how the new section starts.
function sectionStart(p:Element) {
  for (let node:Element|null = p; node; node=sibling(node,"nextSibling")) {
    if (node.namespaceURI!==W) continue
    const section = node.localName==="sectPr" ? node : child(child(node,"pPr"),"sectPr")
    if (!section) continue
    const type = child(section,"type")?.getAttributeNS(W,"val") ?? "nextPage"
    return ["nextPage","evenPage","oddPage"].includes(type) ? "manual" : "unsafe"
  }
  return "manual" // implicit final section
}

// Inspect the edge facing the boundary. A break before the final title
// text or after the first body text does not separate those two blocks.
function edge(p:Element, leading:boolean) {
  const nodes = Array.from(p.getElementsByTagNameNS(W,"*"))
  for (const n of leading ? nodes : nodes.reverse()) {
    if (n.localName==="br" && n.getAttributeNS(W,"type")==="page") return "page"
    if (n.localName==="t" && n.textContent?.trim()) return "content"
    if (["drawing","pict","object","fldChar","fldSimple","sym","footnoteReference"].includes(n.localName!))
      return "content"
  }
  return "empty"
}

export function boundaryReader(styles:Document | undefined) {
  const read = paragraphReader(styles)
  const setting = {feature:"pageBreakBefore"} as const
  return function boundaryBefore(p:Element):"manual"|"before"|"missing"|"unsafe" {
    if (p.namespaceURI!==W || p.localName!=="p" || p.parentNode?.localName!=="body") return "unsafe"
    if (edge(p,true)==="page") return "manual"
    for (let prev=sibling(p,"previousSibling"); prev; prev=sibling(prev,"previousSibling")) {
      if (prev.namespaceURI!==W) return "unsafe"
      if (prev.localName==="tbl") break
      if (prev.localName!=="p") return "unsafe"
      if (child(child(prev,"pPr"),"sectPr")) return sectionStart(p)
      const end = edge(prev,false)
      if (end==="page") return "manual"
      if (end==="content") break
      const spacer = read(prev,setting)
      if (!spacer) return "unsafe"
      if (spacer==="On") return "manual"
    }
    const value = read(p,setting)
    return value==="On" ? "before" : value==="Off" ? "missing" : "unsafe"
  }
}
