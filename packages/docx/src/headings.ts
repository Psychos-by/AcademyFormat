import { XMLSerializer, type Document, type Element } from "@xmldom/xmldom"
import { W, type readPackage } from "./package.ts"

const stylePart = "word/styles.xml"
const value = (el: Element, name: string) =>
  Array.from(el.childNodes).find(n => n.namespaceURI === W && n.localName === name) as Element | undefined

function newHeading(doc: Document, id: string, level: number) {
  const root = doc.documentElement!
  const prefix = root.prefix || "w"
  function append(parent: Element, tag: string, val?: string) {
    const node = doc.createElementNS(W,prefix + ":" + tag)
    if (val !== undefined) node.setAttributeNS(W,prefix + ":val",val)
    parent.appendChild(node)
    return node
  }
  const style = append(root,"style")
  style.setAttributeNS(W,prefix + ":type","paragraph")
  style.setAttributeNS(W,prefix + ":styleId",id)
  append(style,"name","heading " + level)
  append(style,"qFormat")
  append(append(style,"pPr"),"outlineLvl",String(level-1))
  return style
}

// Never modify an existing definition, which may be shared by unselected content.
export function headingStyles(pkg: Awaited<ReturnType<typeof readPackage>>) {
  const doc = pkg.docs.get(stylePart)
  const byId = new Map<string,Element>()
  const byLevel = new Map<number,string>()
  let indexed = false
  let added = false

  function index() {
    if (!doc || doc.documentElement?.namespaceURI !== W || doc.documentElement.localName !== "styles")
      throw Error("Missing Word style definitions")
    const links = pkg.docs.get("word/_rels/document.xml.rels")
    const linked = Array.from(links?.getElementsByTagNameNS("*","Relationship") ?? [])
      .filter(el => el.getAttribute("Type")?.endsWith("/styles"))
    if (linked.length !== 1 || !["styles.xml","/word/styles.xml"].includes(linked[0]!.getAttribute("Target") ?? ""))
      throw Error("Unsupported style relationship")
    for (const style of Array.from(doc.getElementsByTagNameNS(W,"style"))) {
      const id = style.getAttributeNS(W,"styleId")
      if (!id) continue
      if (byId.has(id)) throw Error("Ambiguous style ID")
      byId.set(id,style)
      if (style.getAttributeNS(W,"type") !== "paragraph") continue
      const name = value(style,"name")?.getAttributeNS(W,"val")
      const match = /^heading\s*([123])$/i.exec(name ?? id)
      if (!match) continue
      const level = Number(match[1])
      if (byLevel.has(level)) throw Error("Ambiguous heading style")
      byLevel.set(level,id)
    }
    indexed = true
  }

  function numbered(id: string | null | undefined) {
    const visited = new Set<string>()
    while (id) {
      const style = byId.get(id)
      if (!style || visited.has(id)) throw Error("Unresolved style inheritance")
      visited.add(id)
      const props = value(style,"pPr")
      if (props && value(props,"numPr")) return true
      id = value(style,"basedOn")?.getAttributeNS(W,"val")
    }
    return false
  }

  function resolve(p: Element, level: number) {
    if (!indexed) index()
    const props = value(p,"pPr")
    const previous = props && value(props,"pStyle")?.getAttributeNS(W,"val")
    let id = byLevel.get(level)
    if (!id) {
      id = "Heading" + level
      if (byId.has(id) || Array.from(pkg.body.getElementsByTagNameNS(W,"pStyle"))
          .some(style => style.getAttributeNS(W,"val") === id))
        throw Error("Heading style ID already referenced")
      byId.set(id,newHeading(doc!,id,level))
      byLevel.set(level,id)
      added = true
    }
    if (previous !== id && (numbered(previous) || numbered(id)))
      throw Error("Heading change would affect inherited numbering")
    return id
  }
  function save() {
    if (added) pkg.parts.set(stylePart,Buffer.from(new XMLSerializer().serializeToString(doc!)))
  }
  return {resolve,save}
}
