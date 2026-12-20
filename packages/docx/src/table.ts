import { Rule } from "@academy/core"
import type { Element } from "@xmldom/xmldom"
import { W } from "./package.ts"
import { formatCell } from "./cell.ts"

export const tableCapabilities = Object.freeze({
  tableBorders: true, clearHeaderShading:true, repeatHeader: true, tableText: true,
  fontFamily: true, fontSizePt: true, alignment: true,
  spaceBeforePt: true, spaceAfterPt: true, lineSpacing: true,
})

type Borders = Extract<Rule,{feature:"tableBorders"}>["value"]
const direct = (parent: Element, name: string) => Array.from(parent.childNodes)
  .filter((node): node is Element => node.nodeType === 1 && node.namespaceURI === W && node.localName === name)

// Only infer a header on a simple rectangular table with distinct, styled
// labels above a consistently numeric column. A repeat marker takes priority.
export function likelyHeader(table:Element) {
  const rows = direct(table,"tr").map(row=>direct(row,"tc"))
  const first = rows[0]
  if (!first || first.length<2 || rows.length<3 || rows.some(row=>row.length!==first.length) ||
      ["tblHeader","gridBefore","gridAfter","tblPrEx","tblPrChange","tcPrChange","trPrChange"]
        .some(tag=>table.getElementsByTagNameNS(W,tag).length)) return false
  const text = (cell:Element)=>Array.from(cell.getElementsByTagNameNS(W,"t")).map(t=>t.textContent).join("").trim()
  const labels = first.map(text)
  if (new Set(labels).size!==labels.length || !labels.every(t=>t.length<=100 && /\p{L}/u.test(t))) return false
  const shaded = (cell:Element)=>direct(cell,"tcPr").some(props=>direct(props,"shd").some(shade=>
    /^(?!ffffff)[0-9a-f]{6}$/i.test(shade.getAttributeNS(W,"fill") ?? "")))
  const bold = (cell:Element)=>Array.from(cell.getElementsByTagNameNS(W,"b")).some(b=>
    ["1","true","on"].includes(b.getAttributeNS(W,"val") ?? "1"))
  const sample = rows.slice(1,4)
  const distinct = [shaded,bold].some(test=>first.every(test) && sample.every(row=>row.every(c=>!test(c))))
  return distinct && first.some((_,i)=>sample.every(row=>/^[+−-]?\d+(?:[.,]\d+)?%?$/.test(text(row[i]!))))
}

function child(parent: Element, name: string, preceding: string[]) {
  const found = direct(parent,name)
  if (found.length > 1) throw Error("Duplicate table property")
  if (found[0]) return found[0]
  const node = parent.ownerDocument!.createElementNS(W,(parent.prefix ?? "w") + ":" + name)
  const next = Array.from(parent.childNodes).find(n => n.nodeType === 1 && !preceding.includes(n.localName ?? ""))
  parent.insertBefore(node,next ?? null)
  return node
}

function edges(parent: Element, name: "tcBorders"|"tblBorders", values: Record<string,"single"|"none">) {
  const container = child(parent,name,name === "tblBorders"
    ? ["tblStyle","tblpPr","tblOverlap","bidiVisual","tblStyleRowBandSize","tblStyleColBandSize","tblW","jc","tblCellSpacing","tblInd"]
    : ["cnfStyle","tcW","gridSpan","hMerge","vMerge"])
  for (const node of Array.from(container.childNodes)) {
    if (node.nodeType === 1 && (node.namespaceURI !== W ||
        !["left","right","start","end","top","bottom","insideH","insideV"].includes(node.localName ?? "")))
      throw Error("Unsupported diagonal or extended borders")
    if (node.nodeType === 1) container.removeChild(node)
  }
  for (const [side,style] of Object.entries(values)) {
    const prefix = container.prefix ?? "w"
    const edge = parent.ownerDocument!.createElementNS(W,prefix + ":" + side)
    edge.setAttributeNS(W,prefix + ":val",style === "single" ? "single" : "nil")
    if (style === "single") {
      edge.setAttributeNS(W,prefix + ":sz","8")
      edge.setAttributeNS(W,prefix + ":color","000000")
    }
    container.appendChild(edge)
  }
}

function applyBorders(table: Element, rows: Element[][], b: Borders, header: boolean) {
  if (!header && b.headerBottom !== b.insideHorizontal) throw Error("Unconfirmed header")
  const props = child(table,"tblPr",[])
  edges(props,"tblBorders",{top:b.top,left:b.left,bottom:b.bottom,right:b.right,
    insideH:b.insideHorizontal,insideV:b.insideVertical})
  // Explicit opposing edges suppress inherited and conflicting cell borders.
  const horizontal = (boundary: number) => boundary === 1 && header ? b.headerBottom : b.insideHorizontal
  rows.forEach((row,i) => row.forEach((cell,j) => {
    edges(child(cell,"tcPr",[]),"tcBorders",{
      top:i === 0 ? b.top : horizontal(i),
      left:j === 0 ? b.left : b.insideVertical,
      bottom:i === rows.length-1 ? b.bottom : horizontal(i+1),
      right:j === row.length-1 ? b.right : b.insideVertical,
    })
  }))
}

export function formatTable(table: Element, header: boolean, rules: readonly Rule[],
  overrides: ReadonlyMap<Element, Rule[]>) {
  const tr = direct(table,"tr")
  const rows = tr.map(row => direct(row,"tc"))
  if (!rows.length || !rows[0]!.length || rows.some(row => row.length !== rows[0]!.length) ||
      table.getElementsByTagNameNS(W,"tc").length !== rows.length*rows[0]!.length ||
      ["tblPrEx","gridBefore","gridAfter","tblPrChange","tcPrChange","trPrChange"].some(
        tag => table.getElementsByTagNameNS(W,tag).length)) throw Error("Unsupported complex table")
  const markers = Array.from(table.getElementsByTagNameNS(W,"tblHeader"))
  if (markers.length > 1 || markers.some(m => m.parentNode?.localName !== "trPr" ||
      m.parentNode.parentNode !== tr[0])) throw Error("Unsupported complex header")
  const text = rules.find(r => r.feature === "tableText")
  if (text?.value.header && !header) throw Error("Unconfirmed header")
  for (const rule of rules) {
    if (rule.feature==="clearHeaderShading") {
      if (!header) throw Error("Unconfirmed header")
      if (rule.value) for (const cell of rows[0]!) for (const props of direct(cell,"tcPr"))
        for (const shade of direct(props,"shd")) props.removeChild(shade)
    } else if (rule.feature === "repeatHeader") {
      if (!header)
        throw Error("Unconfirmed or complex header")
      const props = child(tr[0]!,"trPr",["tblPrEx"])
      const marker = child(props,"tblHeader",["cnfStyle","divId","gridBefore","gridAfter","wBefore",
        "wAfter","cantSplit","trHeight"])
      marker.setAttributeNS(W,(marker.prefix ?? "w") + ":val",rule.value ? "1" : "0")
    } else if (rule.feature === "tableBorders") applyBorders(table,rows,rule.value,header)
    else if (rule.feature !== "tableText") throw Error("Unsupported table property")
  }
  rows.forEach((row,i) => row.forEach((cell,j) => {
    const merged = new Map<string,Rule>()
    if (text) {
      const styles = text.value
      const values = {...styles.all, ...(header && i === 0 ? undefined : styles.body),
        ...(j === 0 ? styles.firstColumn : undefined), ...(header && i === 0 ? styles.header : undefined)}
      for (const [feature,value] of Object.entries(values))
        merged.set(feature,Rule.parse({...text,feature,value}))
    }
    for (const override of overrides.get(cell) ?? []) merged.set(override.feature,override)
    if (merged.size) formatCell(cell,[...merged.values()])
  }))
}
