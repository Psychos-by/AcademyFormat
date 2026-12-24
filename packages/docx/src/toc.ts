import type { Operation } from "@academy/core"
import type { Element } from "@xmldom/xmldom"
import { paragraphReader } from "./compareParagraph.ts"
import { boundaryReader } from "./boundary.ts"
import { W, type readPackage } from "./package.ts"
import { hasToc, refresh } from "./pagination.ts"
import { setOutlineLevel } from "./paragraph.ts"

type Package = Awaited<ReturnType<typeof readPackage>>
type Anchor = {element:Element}
type Entry = {text:string,level:number,page:number}
const instruction = ' TOC \\o "1-3" \\u '
const all = (node:Element,tag:string) => Array.from(node.getElementsByTagNameNS(W,tag))
const val = (node:Element,tag:string) => all(node,tag)[0]?.getAttributeNS(W,"val")
const textOf = (p:Element) => all(p,"t").map(t=>t.textContent).join("").trim()
const heading = /^(?:heading|nagłówek)\s*([123])$/iu

function writeField(before:Element,entries:Entry[],boundary:"before"|"manual"|undefined) {
  const doc = before.ownerDocument!
  function add(parent:Element,tag:string,attrs:Record<string,string>={}) {
    const node = doc.createElementNS(W,"w:"+tag)
    for (const [k,v] of Object.entries(attrs)) node.setAttributeNS(W,"w:"+k,v)
    parent.appendChild(node)
    return node
  }
  // Writer can fold an immediately preceding break into the first index
  // paragraph and lose it on refresh. Keep that boundary outside the field.
  if (boundary) {
    const spacer = doc.createElementNS(W,"w:p")
    before.parentNode!.insertBefore(spacer,before)
    const props = add(spacer,"pPr")
    if (boundary==="before") add(props,"pageBreakBefore")
    add(props,"spacing",{before:"0",after:"0",line:"20",lineRule:"exact"})
  }
  for (const [i,entry] of entries.entries()) {
    const p = doc.createElementNS(W,"w:p")
    before.parentNode!.insertBefore(p,before)
    const props = add(p,"pPr")
    add(add(props,"tabs"),"tab",{val:"right",leader:"dot",pos:"8000"})
    add(props,"ind",{left:String((entry.level-1)*360)})
    add(props,"outlineLvl",{val:"9"})
    if (!i) {
      add(add(p,"r"),"fldChar",{fldCharType:"begin",dirty:"true"})
      const code = add(add(p,"r"),"instrText")
      code.setAttributeNS("http://www.w3.org/XML/1998/namespace","xml:space","preserve")
      code.textContent = instruction
      add(add(p,"r"),"fldChar",{fldCharType:"separate"})
    }
    add(add(p,"r"),"t").textContent = entry.text
    add(add(p,"r"),"tab")
    add(add(p,"r"),"t").textContent = String(entry.page)
    if (i===entries.length-1) add(add(p,"r"),"fldChar",{fldCharType:"end"})
  }
}

export type Contents = {reason:string, entries?:Entry[], start?:number, spacer?:boolean}
export function insertContents(pkg:Package,op:Operation,anchors:Map<string,Anchor>,
  protectedIds:ReadonlySet<string>,pages?:number[]):Contents {
  if (hasToc(pkg.body)) {
    refresh(pkg,true)
    return {reason:"toc-refresh-required"}
  }
  const body = pkg.body.getElementsByTagNameNS(W,"body")[0]!
  const paragraphs = all(body,"p")
  const manual = {reason:"toc-manual"}
  const unclear = {reason:"toc-ambiguous"}
  if (op.toc?.manualContents || paragraphs.some(p=>{
    const text = textOf(p).normalize("NFC")
    if (/^(?:table of contents|contents|spis tre[sś]ci|toc)\s*:?$/iu.test(text) ||
        /^(?:toc|spis\s*tre[sś]ci)/iu.test(val(p,"pStyle") ?? "")) return true
    const page = /(?:\d{1,6}|[ivxlcdm]{1,12})$/iu.exec(text)
    if (!page) return false
    const prefix = text.slice(0,page.index)
    return /(?:\.{2}|…|\s{3})$/u.test(prefix) || /(?:\.{2}|…)$/u.test(prefix.trimEnd()) ||
      all(p,"tab").some(t=>t.parentNode?.localName==="r")
  })) return manual
  if (op.toc?.ambiguousTitle || all(body,"pgNumType").length ||
      all(body,"instrText").some(t=>/^\s*TOC\b/i.test(t.textContent ?? ""))) return unclear

  const styles = pkg.docs.get("word/styles.xml")
  const read = paragraphReader(styles)
  const ids = new Map(Array.from(anchors,([id,a])=>[a.element,id]))
  const assigned = new Map(op.toc?.headings.map(h=>[h.id,h.level]))
  const titles = new Set(op.toc?.titleIds)
  const targets:{node:Element,entry:Entry}[] = []
  for (const node of paragraphs) {
    const id = ids.get(node)
    if (!id) return unclear
    const style = val(node,"pStyle") ?? ""
    const effective = read(node,{feature:"headingLevel"})
    const native = Number(heading.exec(effective ?? "")?.[1])
    if (effective && /^Heading [4-9]$/.test(effective)) continue
    const level = native || Number(heading.exec(style)?.[1]) || assigned.get(id)
    if (!level || level>3) continue
    const text = textOf(node)
    if (node.parentNode!==body || protectedIds.has(id) || titles.has(id) || !text ||
        ["numPr","drawing","br","fldChar","fldSimple"].some(tag=>all(node,tag).length)) return unclear
    targets.push({node,entry:{text,level,page:pages?.[targets.length] ?? 1}})
  }
  const first = targets[0]?.node
  if (!first || targets[0]!.entry.level!==1) return unclear
  const start = paragraphs.indexOf(first)
  const boundary = boundaryReader(styles)(first)
  const preceding = paragraphs.slice(0,start)
  const cover = preceding.some(p=>titles.has(ids.get(p)!) || val(p,"pStyle")==="Title")
  if (boundary==="unsafe" || boundary==="missing" && preceding.some(p=>textOf(p) || all(p,"drawing").length))
    return unclear
  if (pages && (pages.length!==targets.length || pages.some(p=>!Number.isInteger(p) || p<1 || p>500)))
    throw Error("Invalid TOC pagination")
  for (const {node,entry} of targets) {
    if (read(node,{feature:"headingLevel"})!=="Heading "+entry.level) setOutlineLevel(node,entry.level)
  }
  const entries = targets.map(t=>t.entry)
  const separator = boundary==="manual" || cover && boundary==="before" ? boundary : undefined
  writeField(first,entries,separator)
  refresh(pkg,true)
  return {reason:"toc-refresh-required",entries,start,spacer:!!separator}
}

// Called only after byte-for-byte replay. Remove exactly the generated result
// range from the temporary comparison DOM, leaving all original fields intact.
export function detachContents(pkg:Package,contents:Contents) {
  if (!contents.entries || contents.start===undefined) return
  const saved = all(pkg.body.documentElement!,"p")
  const start = contents.start + (contents.spacer ? 1 : 0)
  if (contents.spacer) {
    const spacer = saved[contents.start]!
    if (spacer.parentNode?.localName!=="body" || all(spacer,"r").length) throw Error("Invalid TOC boundary")
    spacer.parentNode.removeChild(spacer)
  }
  const paragraphs = saved.slice(start,start+contents.entries.length)
  const codes = paragraphs.flatMap(p=>all(p,"instrText").map(t=>t.textContent))
  const markers = paragraphs.flatMap(p=>all(p,"fldChar").map(t=>t.getAttributeNS(W,"fldCharType")))
  if (codes.length!==1 || codes[0]!==instruction || markers.join()!=="begin,separate,end") throw Error("Invalid TOC")
  for (const [i,p] of paragraphs.entries()) {
    const entry = contents.entries[i]!
    if (p.parentNode?.localName!=="body" || textOf(p)!==entry.text+entry.page) throw Error("Invalid TOC entry")
    p.parentNode.removeChild(p)
  }
}
