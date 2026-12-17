import { createHash } from "node:crypto"
import { Block, Operation, type Rule } from "@academy/core"
import { zipSync } from "fflate"
import { XMLSerializer, type Document, type Element } from "@xmldom/xmldom"
import { formatTable } from "./table.ts"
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
      if (kind === "cell" && parentId) block.tableId = parentId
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
        const first = descendants(el,"tr")[0]
        const header = first?.getElementsByTagNameNS(W,"tblHeader")[0]
        block.confirmedHeader = !!header && header.parentNode?.localName === "trPr" &&
          header.parentNode.parentNode === first && first?.parentNode === el &&
          ["1","true","on"].includes(header.getAttributeNS(W,"val") ?? "1")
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

export async function openManuscript(input: Uint8Array, confirmedHeaders: readonly string[] = []) {
  const pkg = await readPackage(input)
  const {documentId, blocks, details, anchors} = inventory(pkg)
  if (!blocks.some(b => b.kind === "paragraph" || b.kind === "table")) throw Error("Empty manuscript")

  // Preserve a private inventory even if a caller mutates a returned block.
  const physical = new Map(blocks.map(b => [b.id,{...b}]))
  for (const id of confirmedHeaders) {
    const table = physical.get(id)
    if (!table || table.kind !== "table" || table.protected) throw Error("Invalid header confirmation")
    table.confirmedHeader = true
  }
  const warnings = blocks.filter(b => b.kind === "table" && b.protected).map(b => ({
    target:b.id, reason: descendants(anchors.get(b.id)!.element,"tbl").length ||
      ["gridSpan","vMerge","hMerge"].some(k => descendants(anchors.get(b.id)!.element,k).length)
      ? "merged-or-nested-grid" : anchors.get(b.id)!.element.parentNode?.localName === "tc"
        ? "nested-table" : "protected-layout",
  }))

  function changes(operations: readonly Operation[]) {
    const groups = new Map<string,{rules:Rule[], cells:Map<string,Rule[]>}>()
    const keys = new Set<string>()
    const ids = new Set<string>()
    for (const {documentId: version, rule} of Operation.array().parse(operations)) {
      const block = physical.get(rule.target)
      const key = rule.target + ":" + rule.feature
      if (version !== documentId || !block || keys.has(key) || ids.has(rule.ruleId))
        throw Error("Invalid operation target")
      keys.add(key)
      ids.add(rule.ruleId)
      const tableId = block.kind === "table" ? block.id : block.tableId
      const table = tableId && physical.get(tableId)
      if (!tableId || !table || table.protected || block.protected || anchors.get(tableId)?.part !== main)
        throw Error("Unsupported or protected table")
      const group = groups.get(tableId) ?? {rules:[],cells:new Map<string,Rule[]>()}
      if (block.kind === "cell") {
        const list = group.cells.get(block.id) ?? []
        list.push(rule)
        group.cells.set(block.id,list)
      } else group.rules.push(rule)
      groups.set(tableId,group)
    }
    return groups
  }

  async function renderParts(operations: readonly Operation[]) {
    const edits = changes(operations)
    if (!edits.size) return pkg.parts
    const copy = await readPackage(pkg.original)
    const fresh = inventory(copy)
    for (const [id,group] of edits) {
      const cells = new Map<Element,Rule[]>()
      for (const [cellId,rules] of group.cells) cells.set(fresh.anchors.get(cellId)!.element,rules)
      formatTable(fresh.anchors.get(id)!.element,physical.get(id)!.confirmedHeader === true,group.rules,cells)
    }
    copy.parts.set(main,Buffer.from(new XMLSerializer().serializeToString(copy.body)))
    return copy.parts
  }

  async function validate(candidate: Uint8Array, operations: readonly Operation[] = []) {
    const parsed = Operation.array().parse(operations)
    const output = await readPackage(candidate)
    const expected = await renderParts(parsed)
    if (output.parts.size !== expected.size) throw Error("Unexpected DOCX parts")
    for (const [path, original] of expected) {
      const part = output.parts.get(path)
      if (!part || !original.equals(part)) throw Error("Unexpected DOCX change")
    }
    if (parsed.length && protectedXml(output.body) !== protectedXml(pkg.body))
      throw Error("Table edit changed protected content")
    return Uint8Array.from(output.original)
  }

  async function revise(operations: readonly Operation[]) {
    const parsed = Operation.array().parse(operations)
    if (!parsed.length) return validate(pkg.original)
    const parts = await renderParts(parsed)
    return validate(zipSync(Object.fromEntries(parts)),parsed)
  }
  return {documentId, blocks: Array.from(physical.values(),b => ({...b})), details, warnings, validate, revise}
}

// Independently compare everything except supported formatting nodes. The exact
// part comparison above also rejects changes to unrequested properties or targets.
function protectedXml(doc: Document) {
  const root = doc.documentElement!.cloneNode(true) as Element
  const allowed = new Set(["tblPr/tblBorders","tcPr/tcBorders","trPr/tblHeader",
    "pPr/jc","pPr/spacing","pPr/snapToGrid","pPr/contextualSpacing",
    "rPr/rFonts","rPr/sz","rPr/szCs"])
  const wrappers = new Set(["tblPr","tcPr","trPr","pPr","rPr"])
  for (const node of descendants(root,"*").reverse()) {
    const parent = node.parentNode!
    if (parent.namespaceURI !== W) continue
    if (allowed.has(parent.localName + "/" + node.localName) ||
        (wrappers.has(node.localName!) && !node.childNodes.length && !node.attributes.length))
      parent.removeChild(node)
  }
  return new XMLSerializer().serializeToString(root)
}

// Explicit run requests only. Theme and style inheritance require separate resolution.
export async function requestedFonts(input: Uint8Array) {
  const { docs } = await readPackage(input)
  const fonts = new Set<string>()
  for (const [path,doc] of docs) {
    if (!/^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(path)) continue
    for (const el of Array.from(doc.getElementsByTagNameNS(W,"rFonts"))) {
      for (const key of ["ascii","hAnsi","eastAsia","cs"]) {
        const value = el.getAttributeNS(W,key)?.trim()
        if (value) fonts.add(value)
      }
    }
  }
  return [...fonts].sort()
}
