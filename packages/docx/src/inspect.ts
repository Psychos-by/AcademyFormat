import { createHash } from "node:crypto"
import { Block, Operation } from "@academy/core"
import { zipSync } from "fflate"
import { XMLSerializer, type Element } from "@xmldom/xmldom"
import { main, readPackage, W } from "./package.ts"

type Physical = ReturnType<typeof Block.parse>
type Position = {table: number, row: number, column: number}
type Detail = {
  id: string
  parentId?: string
  position?: Position
  text?: string
  style?: string
  fields?: number
  images?: number
}
type Anchor = {part: string, element: Element}
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
const kinds: ReadonlyMap<string, Physical["kind"]> = new Map([
  ["p","paragraph"], ["tbl","table"], ["tc","cell"], ["sectPr","section"],
  ["drawing","figure"], ["footnote","footnote"],
])
const descendants = (el: Element, local: string) => Array.from(el.getElementsByTagNameNS(W,local))

function inventory(pkg: Awaited<ReturnType<typeof readPackage>>) {
  const anchors = new Map<string, Anchor>()
  const blocks: Physical[] = []
  const details: Detail[] = []
  const documentId = hash(pkg.original)
  let tableCount = 0

  function visit(el: Element, part: string, locked: boolean, parentId?: string, position?: Position) {
    const name = el.namespaceURI === W ? el.localName ?? "" : ""
    if (name === "footnote" && el.hasAttributeNS(W,"type") && el.getAttributeNS(W,"type") !== "normal") return
    const kind = kinds.get(name)
    if (kind === "table") {
      position = {table: ++tableCount, row: 0, column: 0}
      // Nested and merged grids need a separate capability decision.
      locked ||= !!parentId || ["gridSpan","vMerge","hMerge","tbl"].some(k => descendants(el,k).length)
    }
    if (position && name === "tr") { position.row++; position.column = 0 }
    if (position && name === "tc") position.column++
    if (kind) {
      const id = "b_" + documentId.slice(0,24) + "_" + (blocks.length + 1)
      const block: Physical = { id, kind, protected: locked }
      const detail: Detail = {id}
      if (parentId) detail.parentId = parentId
      if (position && kind !== "table") detail.position = {...position}
      if (kind === "paragraph") {
        const content = descendants(el,"*")
        detail.text = content.map(node => {
          if (node.localName === "t") return node.textContent
          if (node.localName === "br") return "\n"
          if (node.localName === "tab") return "\t"
          return ""
        }).join("")
        detail.fields = content.filter(node => node.localName === "fldSimple" ||
          node.getAttributeNS(W,"fldCharType") === "begin").length
        detail.images = content.filter(node => node.localName === "drawing").length
        const style = descendants(el,"pStyle")[0]?.getAttributeNS(W,"val")
        if (style) detail.style = style
        if (position || style === "Title") block.protected = true
      }
      if (kind === "table") {
        const header = descendants(el,"tr")[0]?.getElementsByTagNameNS(W,"tblHeader")[0]
        block.confirmedHeader = !!header && !["0","false","off"].includes(header.getAttributeNS(W,"val") ?? "")
      }
      blocks.push(block)
      details.push(detail)
      anchors.set(id,{part,element:el})
      parentId = id
      locked = block.protected
    }
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === 1) visit(child as Element,part,locked,parentId,position)
    }
  }

  const children = Array.from(pkg.body.getElementsByTagNameNS(W,"body")[0]!.childNodes)
    .filter((child): child is Element => child.nodeType === 1)
  // Freeze each page segment containing a native title until explicitly reviewed.
  let start = 0
  for (let i = 0; i < children.length; i++) {
    if (i !== children.length - 1 && !descendants(children[i]!,"br").some(br => br.getAttributeNS(W,"type") === "page")) continue
    const segment = children.slice(start,i+1)
    const locked = segment.some(el => descendants(el,"pStyle").some(s => s.getAttributeNS(W,"val") === "Title"))
    for (const el of segment) visit(el,main,locked)
    start = i+1
  }
  const notes = pkg.docs.get("word/footnotes.xml")
  if (notes) visit(notes.documentElement!, "word/footnotes.xml", false)
  return { documentId, blocks, details, anchors }
}

export async function readGuideBlocks(input: Uint8Array) {
  const {blocks,details} = inventory(await readPackage(input))
  return details.flatMap((item,i) => blocks[i]!.kind === "paragraph"
    ? [{text: item.text ?? "", ...item.position}] : [])
}

export async function openManuscript(input: Uint8Array) {
  const pkg = await readPackage(input)
  const {documentId, blocks, details, anchors} = inventory(pkg)
  if (!blocks.some(b => b.kind === "paragraph" || b.kind === "table")) throw Error("Empty manuscript")

  // The initial write capability only toggles an existing native header marker.
  // Never rely on the caller's copies of the inventory for authorization.
  const allowed = new Set(blocks.filter(b => b.confirmedHeader && !b.protected && anchors.get(b.id)?.part === main).map(b => b.id))
  function changes(operations: readonly Operation[]) {
    const edits = new Map<string,boolean>()
    for (const {documentId: version, rule} of Operation.array().parse(operations)) {
      if (version !== documentId || !anchors.has(rule.target) || edits.has(rule.target))
        throw Error("Invalid operation target")
      if (rule.feature !== "repeatHeader" || !allowed.has(rule.target))
        throw Error("Unsupported DOCX operation")
      edits.set(rule.target,rule.value)
    }
    return edits
  }

  function header(table: Element) {
    const first = descendants(table,"tr")[0]
    const markers = descendants(table,"tblHeader")
    const marker = markers[0]
    const props = marker?.parentNode
    if (!first || first.parentNode !== table || markers.length !== 1 || !marker ||
        props?.localName !== "trPr" || props.namespaceURI !== W || props.parentNode !== first)
      throw Error("Ambiguous header")
    return marker
  }

  // Verify the actual saved XML by reversing only the approved attributes.
  // Stable IDs are version-specific, so locate corresponding tables by traversal order.
  async function validate(candidate: Uint8Array, operations: readonly Operation[] = []) {
    const edits = changes(operations)
    const output = await readPackage(candidate)
    if (output.parts.size !== pkg.parts.size) throw Error("Unexpected DOCX parts")
    for (const [path, original] of pkg.parts) {
      if (edits.size && path === main) continue
      const part = output.parts.get(path)
      if (!part || !original.equals(part)) throw Error("Unexpected DOCX change")
    }
    if (edits.size) {
      const tables = Array.from(output.body.getElementsByTagNameNS(W,"tbl"))
      let index = 0
      for (const [id,anchor] of anchors) {
        if (anchor.part !== main || anchor.element.localName !== "tbl") continue
        const current = tables[index++]
        if (!edits.has(id)) continue
        if (!current) throw Error("Missing table")
        const marker = header(current)
        if (marker.getAttributeNS(W,"val") !== (edits.get(id) ? "1" : "0"))
          throw Error("Unexpected header setting")
        const old = header(anchor.element).getAttributeNodeNS(W,"val")
        if (old) marker.setAttributeNS(W,old.name,old.value)
        else marker.removeAttributeNS(W,"val")
      }
      const serializer = new XMLSerializer()
      if (serializer.serializeToString(output.body) !== serializer.serializeToString(pkg.body))
        throw Error("Unexpected DOCX change")
    }
    return Uint8Array.from(output.original)
  }

  async function revise(operations: readonly Operation[]) {
    const parsed = Operation.array().parse(operations)
    const edits = changes(parsed)
    if (!edits.size) return validate(pkg.original)
    const copy = await readPackage(pkg.original)
    const fresh = inventory(copy)
    for (const [id,value] of edits) {
      const marker = header(fresh.anchors.get(id)!.element)
      const attr = marker.getAttributeNodeNS(W,"val")
      if (!attr && !marker.prefix) throw Error("Unsupported header namespace")
      marker.setAttributeNS(W,attr?.name ?? marker.prefix + ":val",value ? "1" : "0")
    }
    copy.parts.set(main,Buffer.from(new XMLSerializer().serializeToString(copy.body)))
    return validate(zipSync(Object.fromEntries(copy.parts)), parsed)
  }
  return {documentId, blocks, details, validate, revise}
}
