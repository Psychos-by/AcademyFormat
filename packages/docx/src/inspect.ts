import { insertContents, detachContents, type Contents } from "./toc.ts"
import { boundaryReader } from "./boundary.ts"
import { createHash } from "node:crypto"
import { Block, Operation, safeTitleSetting, type Rule } from "@academy/core"
import { zipSync } from "fflate"
import { XMLSerializer, type Document, type Element } from "@xmldom/xmldom"
import { compareFormatting } from "./compare.ts"
import { headingStyles } from "./headings.ts"
import { applyPagination, hasToc } from "./pagination.ts"
import { formatParagraph, normalizeIndent } from "./paragraph.ts"
import { formatSection } from "./section.ts"
import { formatTable, likelyHeader } from "./table.ts"
import { main, readPackage, W } from "./package.ts"

const footnotes = "word/footnotes.xml"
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
  numberedList?: boolean
}
type Anchor = {part: string, element: Element}
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
const kinds: ReadonlyMap<string, Physical["kind"]> = new Map([
  ["p","paragraph"], ["tbl","table"], ["tc","cell"], ["sectPr","section"],
  ["drawing","figure"], ["footnote","footnote"],
])
const descendants = (el: Element, local: string) => Array.from(el.getElementsByTagNameNS(W,local))

// Only a standalone page-break run can be discarded. Reject even bookmarks,
// formatting, revision markup and non-Word children in the same paragraph.
function standaloneBreak(p:Element) {
  const run = p.firstChild
  const br = run?.firstChild
  return p.parentNode?.localName==="body" && p.childNodes.length===1 &&
    run?.namespaceURI===W && run.localName==="r" && run.childNodes.length===1 &&
    br?.namespaceURI===W && br.localName==="br" && !br.childNodes.length &&
    (br as Element).getAttributeNS(W,"type")==="page"
}

function inventory(pkg: Awaited<ReturnType<typeof readPackage>>) {
  const anchors = new Map<string, Anchor>()
  const blocks: Physical[] = []
  const details: Detail[] = []
  const documentId = hash(pkg.original)
  let tableCount = 0
  let fieldDepth = 0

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
      if (kind === "footnote") {
        const paragraphs = descendants(el,"p")
        block.protected ||= !paragraphs.length || paragraphs.some(p => p.parentNode !== el) ||
          ["fldChar","instrText","fldSimple","tbl"].some(k => descendants(el,k).length)
      }
      if (kind === "cell" && parentId) block.tableId = parentId
      const detail: Detail = {id}
      if (parentId) detail.parentId = parentId
      if (position && kind !== "table") detail.position = {...position}
      if (kind === "paragraph") {
        if (standaloneBreak(el)) block.standalonePageBreak = true
        if (descendants(el,"numPr").length) detail.numberedList = true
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
        // A complex field can span several paragraphs (notably a generated TOC).
        if (fieldDepth || position || parentId || style === "Title" || detail.fields ||
            content.some(n => n.localName === "instrText" || n.localName === "fldChar"))
          block.protected = true
        for (const node of content) {
          if (node.localName !== "fldChar") continue
          const type = node.getAttributeNS(W,"fldCharType")
          if (type === "begin") fieldDepth++
          if (type === "end") fieldDepth = Math.max(0,fieldDepth-1)
        }
      }
      if (kind === "table") {
        const first = descendants(el,"tr")[0]
        const header = first?.getElementsByTagNameNS(W,"tblHeader")[0]
        block.confirmedHeader = (!locked && !header && likelyHeader(el)) || !!header && header.parentNode?.localName === "trPr" &&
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

  const body = pkg.body.getElementsByTagNameNS(W,"body")[0]!
  const children = Array.from(body.childNodes).filter((child): child is Element => child.nodeType === 1)
  // Page breaks delimit title text protection. Only real section boundaries
  // delimit page geometry. Keep the title flag for numbering checks.
  const pageStart = boundaryReader(pkg.docs.get("word/styles.xml"))
  let start = 0
  let sectionStart = 0
  let sharedTitle = false
  function finishSection(section: Physical) {
    section.protected ||= sharedTitle
    const node = anchors.get(section.id)!.element
    const size = descendants(node,"pgSz")[0]
    if (size?.getAttributeNS(W,"orient") === "landscape" ||
        Number(size?.getAttributeNS(W,"w")) > Number(size?.getAttributeNS(W,"h"))) section.landscape = true
    for (let j = sectionStart; j < blocks.length; j++) blocks[j]!.sectionId = section.id
    sectionStart = blocks.length
    sharedTitle = false
  }
  for (let i = 0; i < children.length; i++) {
    const current = children[i]!
    const sectionEnd = current.namespaceURI === W && (current.localName === "sectPr" ||
      (current.localName === "p" && descendants(current,"sectPr").some(node =>
        node.parentNode?.localName === "pPr" && node.parentNode.parentNode === current)))
    if (!sectionEnd && i !== children.length-1 &&
        !descendants(current,"br").some(br => br.getAttributeNS(W,"type") === "page")) continue
    const segment = children.slice(start,i+1)
    // A native Title without a physical end must not lock the entire manuscript.
    // The title paragraph itself is always protected in visit().
    const bounded = start>0 || current.localName==="p" && (sectionEnd ||
      descendants(current,"br").some(br=>br.getAttributeNS(W,"type")==="page"))
    const locked = bounded && segment.some(el => descendants(el,"pStyle").some(s => s.getAttributeNS(W,"val") === "Title"))
    sharedTitle ||= locked
    for (const [offset,el] of segment.entries()) {
      const index = blocks.length
      visit(el,main,locked)
      if (start+offset<32 && el.namespaceURI===W && el.localName==="p")
        blocks[index]!.pageStart = pageStart(el)
    }
    if (sectionEnd) {
      const section = blocks.slice(sectionStart).filter(b => b.kind === "section")
      if (section.length !== 1) throw Error("Ambiguous section boundary")
      finishSection(section[0]!)
    }
    start = i+1
  }
  if (children.at(-1)?.localName !== "sectPr") {
    // A missing final sectPr represents an implicit section. Materialize only
    // on a copy when a validated operation actually targets it.
    visit(pkg.body.createElementNS(W,(body.prefix || "w") + ":sectPr"),main,false)
    finishSection(blocks.at(-1)!)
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

  if (hasToc(pkg.body)) warnings.push({target:documentId,reason:"toc-refresh-required"})

  function changes(operations: readonly Operation[]) {
    const groups = new Map<string,{rules:Rule[], cells:Map<string,Rule[]>}>()
    const layout = new Map<string,Rule[]>()
    const keys = new Set<string>()
    const ids = new Set<string>()
    for (const {documentId: version, rule} of Operation.array().parse(operations)) {
      const block = physical.get(rule.target)
      const key = rule.target + ":" + rule.feature
      if (version !== documentId || !block || keys.has(key) || ids.has(rule.ruleId))
        throw Error("Invalid operation target")
      keys.add(key)
      ids.add(rule.ruleId)
      if (block.kind === "section" || block.kind === "paragraph" || block.kind === "footnote") {
        if ((block.protected && !(block.kind === "section" && safeTitleSetting(rule))) ||
            anchors.get(block.id)?.part !== (block.kind === "footnote" ? footnotes : main) ||
            (block.landscape && rule.feature!=="insertToc" && rule.source.kind !== "override")) throw Error("Protected layout target")
        const list = layout.get(block.id) ?? []
        list.push(rule)
        layout.set(block.id,list)
        continue
      }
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
    return {groups,layout}
  }

  function removeBreaks(inventoryAnchors:Map<string,Anchor>, operations:readonly Operation[]) {
    const targets = new Set(operations.map(op=>op.rule.target))
    for (const {removeBreakId,rule} of operations) {
      if (!removeBreakId) continue
      const gap = inventoryAnchors.get(removeBreakId)?.element
      const heading = inventoryAnchors.get(rule.target)?.element
      let next = gap?.nextSibling
      while (next?.nodeType===3 && !next.textContent?.trim()) next = next.nextSibling
      if (rule.feature!=="pageBreakBefore" || rule.value || !gap || !standaloneBreak(gap) ||
          physical.get(removeBreakId)?.protected || targets.has(removeBreakId) ||
          next!==heading || heading?.localName!=="p") throw Error("Invalid page break removal")
      gap.parentNode!.removeChild(gap)
    }
  }

  // Only caches issued by this manuscript's renderer may vary from the
  // initial pagination. Replay still checks every part against the plan.
  const paginationByHash = new Map<string,number[]>()
  async function renderParts(operations: readonly Operation[],pages?:number[]) {
    let contents:Contents|undefined
    const {groups,layout} = changes(operations)
    if (!groups.size && !layout.size) return {parts:pkg.parts,contents}
    const copy = await readPackage(pkg.original)
    const fresh = inventory(copy)
    removeBreaks(fresh.anchors,operations)
    const styles = headingStyles(copy)
    for (const op of operations) if (op.normalizeIndent) {
      const node = fresh.anchors.get(op.rule.target)!.element
      if (op.rule.feature!=="firstLineMm" || node.localName!=="p") throw Error("Invalid indent normalization")
      normalizeIndent(node)
    }
    let editedNotes = false
    for (const [id,settings] of layout) {
      const rules = settings.filter(r=>r.feature!=="insertToc")
      const node = fresh.anchors.get(id)!.element
      if (node.localName === "sectPr") {
        const pagination: Rule[] = rules.filter(r => r.feature === "pageNumbering" || r.feature === "refreshToc")
        formatSection(node,rules.filter(r => !pagination.includes(r)))
        applyPagination(copy,node,pagination)
        if (!node.parentNode && rules.some(r => r.feature !== "refreshToc"))
          copy.body.getElementsByTagNameNS(W,"body")[0]!.appendChild(node)
      } else if (node.localName === "footnote") {
        if (rules.some(r => r.feature === "captionParts")) throw Error("Expected caption")
        for (const paragraph of descendants(node,"p")) formatParagraph(paragraph,rules)
        editedNotes = true
      } else {
        const heading = rules.find(r => r.feature === "headingLevel")
        formatParagraph(node,rules,heading && styles.resolve(node,heading.value))
      }
    }
    if (editedNotes)
      copy.parts.set(footnotes,Buffer.from(new XMLSerializer().serializeToString(copy.docs.get(footnotes)!)))
    styles.save()
    for (const [id,group] of groups) {
      const cells = new Map<Element,Rule[]>()
      for (const [cellId,rules] of group.cells) cells.set(fresh.anchors.get(cellId)!.element,rules)
      formatTable(fresh.anchors.get(id)!.element,physical.get(id)!.confirmedHeader === true,group.rules,cells)
    }
    const requests = operations.filter(op=>op.rule.feature==="insertToc" && op.rule.value)
    const request = requests[0]
    if (request) {
      if (requests.length!==1 || request.rule.target!==[...physical.values()].find(b=>b.kind==="section")?.id ||
          request.rule.source.kind==="preset") throw Error("Invalid TOC request")
      contents = insertContents(copy,request,fresh.anchors,new Set([...physical.values()].filter(b=>b.protected).map(b=>b.id)),pages)
    }
    if (contents?.entries || groups.size || [...layout].some(([id,rules]) => physical.get(id)!.kind !== "footnote" &&
        rules.some(r => r.feature !== "refreshToc" && r.feature !== "insertToc")))
      copy.parts.set(main,Buffer.from(new XMLSerializer().serializeToString(copy.body)))
    return {parts:copy.parts,contents}
  }

  async function check(candidate: Uint8Array, operations: readonly Operation[]) {
    const parsed = Operation.array().parse(operations)
    const output = await readPackage(candidate)
    const {parts:expected,contents} = await renderParts(parsed,paginationByHash.size ? paginationByHash.get(hash(output.original)) : undefined)
    if (output.parts.size !== expected.size) throw Error("Unexpected DOCX parts")
    for (const [path, original] of expected) {
      const part = output.parts.get(path)
      if (!part || !original.equals(part)) throw Error("Unexpected DOCX change")
    }
    if (contents) detachContents(output,contents)
    // Align original and saved paragraphs only after checking each planned deletion.
    const reference = parsed.some(op=>op.removeBreakId) ? await readPackage(pkg.original) : pkg
    const referenceAnchors = reference===pkg ? anchors : inventory(reference).anchors
    if (reference!==pkg) removeBreaks(referenceAnchors,parsed)
    // Independently read back the serialized formatting. Stable IDs are tied
    // to original bytes, so pair elements by their preserved document order.
    if (parsed.length) {
      const pairs = new Map<Element,Element>()
      for (const tag of ["p","tbl"]) {
        const saved = descendants(output.body.documentElement!,tag)
        const original = descendants(reference.body.documentElement!,tag)
        if (saved.length!==original.length) throw Error("Changed document structure")
        original.forEach((node,i)=>pairs.set(node,saved[i]!))
      }
      for (const {rule} of parsed) {
        const node = pairs.get(referenceAnchors.get(rule.target)!.element)
        if (node) verifyFormatting(node,rule)
      }
    }
    const captions = new Set(parsed.filter(op => op.rule.feature === "captionParts")
      .map(op => referenceAnchors.get(op.rule.target)!.element))
    const indices = new Set<number>()
    if (captions.size) descendants(reference.body.documentElement!,"p").forEach((p,i) => {
      if (captions.has(p)) indices.add(i)
    })
    const normalized = new Set(parsed.filter(op=>op.normalizeIndent).map(op=>referenceAnchors.get(op.rule.target)!.element))
    const indentIndices = new Set<number>()
    if (normalized.size) descendants(reference.body.documentElement!,"p").forEach((p,i)=>{
      if (normalized.has(p)) indentIndices.add(i)
    })
    if (parsed.length && protectedXml(output.body,parsed,indices) !== protectedXml(reference.body,parsed,indices,indentIndices))
      throw Error("Edit changed protected content")
    if (parsed.some(op => physical.get(op.rule.target)?.kind === "footnote") &&
        protectedXml(output.docs.get(footnotes)!,parsed) !== protectedXml(pkg.docs.get(footnotes)!,parsed))
      throw Error("Edit changed protected note content")
    return {output,parsed,contents}
  }

  async function validate(candidate:Uint8Array, operations:readonly Operation[] = []) {
    const {output} = await check(candidate,operations)
    return Uint8Array.from(output.original)
  }

  async function compare(candidate:Uint8Array, operations:readonly Operation[], assignments:readonly {id:string,role:string}[]) {
    const {output,parsed,contents} = await check(candidate,operations)
    if (!parsed.length) return {items:[],checks:[],unverified:0}
    const saved = inventory(output)
    const roles = new Map(assignments.map(a=>[a.id,a.role]))
    const removed = new Set(parsed.map(op=>op.removeBreakId).filter(Boolean))
    // Stable IDs belong to the immutable original. After validation, pair all
    // retained blocks by order, including cells, implicit sections and notes.
    const retained = blocks.filter(b=>!removed.has(b.id))
    if (retained.length!==saved.blocks.length) throw Error("Unexpected comparison inventory")
    const positions = new Map(details.map(d=>[d.id,d.position]))
    const pairs = retained.map(({id,kind,tableId},i)=>{
      const other = saved.blocks[i]!
      if (other.kind!==kind) throw Error("Changed comparison target")
      const position = positions.get(id)
      return {id,role:roles.get(id) ?? "unknown",protected:physical.get(id)!.protected,before:anchors.get(id)!.element,
        after:saved.anchors.get(other.id)!.element,confirmedHeader:physical.get(id)!.confirmedHeader===true,
        ...(tableId ? {tableId} : {}),...(kind==="cell" && position ? {position} : {})}
    })
    return compareFormatting(pkg,output,pairs,parsed,!!contents?.entries)
  }

  async function revise(operations: readonly Operation[]) {
    const parsed = Operation.array().parse(operations)
    if (!parsed.length) return validate(pkg.original)
    const {parts} = await renderParts(parsed)
    return validate(zipSync(Object.fromEntries(parts)),parsed)
  }
  async function toc(candidate:Uint8Array,operations:readonly Operation[]) {
    if (!operations.some(op=>op.rule.feature==="insertToc" && op.rule.value)) return
    const {contents,parsed} = await check(candidate,operations)
    if (!contents?.entries) return
    return {entries:contents.entries,async repaginate(pages:number[]) {
      const values = [...pages]
      const {parts} = await renderParts(parsed,values)
      const bytes = zipSync(Object.fromEntries(parts))
      paginationByHash.set(hash(bytes),values)
      return validate(bytes,parsed)
    }}
  }

  async function tocWarning(candidate:Uint8Array,operations:readonly Operation[]) {
    if (!operations.some(op=>op.rule.feature==="insertToc" && op.rule.value)) return
    return (await check(candidate,operations)).contents?.reason
  }
  return {toc,tocWarning,documentId, blocks: Array.from(physical.values(),b => ({...b})), details, warnings, validate, revise, compare}
}

// Independently compare everything except supported formatting nodes. The exact
// part comparison above also rejects changes to unrequested properties or targets.
function protectedXml(doc: Document, operations: readonly Operation[], captions?: ReadonlySet<number>, indents?:ReadonlySet<number>) {
  const root = doc.documentElement!.cloneNode(true) as Element
  if (indents?.size) descendants(root,"p").forEach((p,i)=>{ if (indents.has(i)) normalizeIndent(p) })
  const allowed = new Set<string>()
  const properties: Partial<Record<Rule["feature"],string[]>> = {
    tableBorders:["tblPr/tblBorders","tcPr/tcBorders"], clearHeaderShading:["tcPr/shd"], repeatHeader:["trPr/tblHeader"],
    insertToc:["pPr/outlineLvl"], headingLevel:["pPr/pStyle","pPr/outlineLvl"], alignment:["pPr/jc"],
    keepTogether:["pPr/keepLines"], keepWithNext:["pPr/keepNext"], widowControl:["pPr/widowControl"],
    pageBreakBefore:["pPr/pageBreakBefore"], firstLineMm:["pPr/ind"], leftIndentMm:["pPr/ind"], rightIndentMm:["pPr/ind"],
    spaceBeforePt:["pPr/spacing","pPr/contextualSpacing"], spaceAfterPt:["pPr/spacing","pPr/contextualSpacing"],
    lineSpacing:["pPr/snapToGrid","pPr/spacing"], fontFamily:["rPr/rFonts"], fontSizePt:["rPr/sz","rPr/szCs"],
    bold:["rPr/b","rPr/bCs"], italic:["rPr/i","rPr/iCs"], underline:["rPr/u"], color:["rPr/color"],
    captionParts:["rPr/b","rPr/bCs","rPr/i","rPr/iCs"],
    pageNumbering:["sectPr/footerReference","sectPr/titlePg"],
    paperSize:["sectPr/pgSz"], orientation:["sectPr/pgSz"],
    marginTopMm:["sectPr/pgMar"], marginBottomMm:["sectPr/pgMar"], marginLeftMm:["sectPr/pgMar"],
    marginRightMm:["sectPr/pgMar"], gutterMm:["sectPr/pgMar"], headerDistanceMm:["sectPr/pgMar"],
    footerDistanceMm:["sectPr/pgMar"],
  }
  for (const {rule} of operations) {
    const features = rule.feature === "tableText"
      ? Object.values(rule.value).flatMap(style => Object.keys(style ?? {})) : [rule.feature]
    for (const feature of features) {
      for (const path of properties[feature as Rule["feature"]] ?? []) allowed.add(path)
    }
  }
  const wrappers = new Set(["tblPr","tcPr","trPr","pPr","rPr","sectPr"])
  for (const node of descendants(root,"*").reverse()) {
    const parent = node.parentNode!
    if (parent.namespaceURI !== W) continue
    if (allowed.has(parent.localName + "/" + node.localName) ||
        (wrappers.has(node.localName!) && !node.childNodes.length && !node.attributes.length))
      parent.removeChild(node)
  }
  // Compare split text runs by their characters and all residual properties.
  // Never coalesce across fields, objects, links or differently styled runs.
  if (captions?.size) {
    for (const [i,p] of descendants(root,"p").entries()) {
      if (!captions.has(i)) continue
      let previous: {text:Element, signature:string} | undefined
      for (const run of Array.from(p.childNodes)) {
        const text = run.lastChild
        if (run.namespaceURI !== W || run.localName !== "r" || text?.namespaceURI !== W ||
            text.localName !== "t" || (run.firstChild !== text &&
            (run.firstChild?.localName !== "rPr" || run.firstChild.nextSibling !== text))) {
          previous = undefined
          continue
        }
        const t = text as Element
        const value = t.textContent!
        t.removeAttributeNS("http://www.w3.org/XML/1998/namespace","space")
        t.textContent = ""
        const signature = new XMLSerializer().serializeToString(run)
        if (previous?.signature === signature) {
          previous.text.textContent += value
          p.removeChild(run)
        } else {
          t.textContent = value
          previous = {text:t,signature}
        }
      }
    }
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

// Verify the key properties that can otherwise be hidden by direct formatting.
function verifyFormatting(node:Element,rule:Rule) {
  function read(path:string,attr="val") {
    let current:Element|undefined = node
    for (const tag of path.split("/")) {
      if (!current) return undefined
      current = Array.from(current.childNodes).find((child):child is Element=>
        child.namespaceURI===W && child.localName===tag && child.nodeType===1)
    }
    return current?.getAttributeNS(W,attr)
  }
  function check(actual:string|null|undefined,expected:string|number) {
    if (actual!==String(expected)) throw Error("Formatting readback failed")
  }
  if (rule.feature==="headingLevel") {
    if (!read("pPr/pStyle")) throw Error("Missing native heading")
    check(read("pPr/outlineLvl"),rule.value-1)
  } else if (rule.feature==="alignment" && node.localName==="p") {
    check(read("pPr/jc"),rule.value==="justify" ? "both" : rule.value)
  } else if (rule.feature==="firstLineMm") {
    check(read("pPr/ind",rule.value<0?"hanging":"firstLine"),Math.abs(Math.round(rule.value*1440/25.4)))
  } else if (rule.feature==="color") check(read("pPr/rPr/color"),rule.value.toUpperCase())
  else if (rule.feature==="fontFamily") check(read("pPr/rPr/rFonts","ascii"),rule.value)
  else if (rule.feature==="fontSizePt") check(read("pPr/rPr/sz"),Math.round(rule.value*2))
  else if (rule.feature==="tableBorders") {
    for (const [side,value] of Object.entries(rule.value)) {
      const tag = side==="insideVertical" ? "insideV" : side==="insideHorizontal" ? "insideH" : side
      const path = side==="headerBottom" ? "tr/tc/tcPr/tcBorders/bottom" : "tblPr/tblBorders/"+tag
      if (side==="headerBottom" && descendants(node,"tr").length===1) continue
      check(read(path),value==="none"?"nil":"single")
    }
  }
}
