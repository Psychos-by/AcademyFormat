import type { Rule } from "@academy/core"
import type { Document, Element } from "@xmldom/xmldom"
import { paragraphReader } from "./compareParagraph.ts"
import { W } from "./package.ts"

const children = (node:Element, name:string) => Array.from(node.childNodes).filter((n):n is Element =>
  n.nodeType===1 && n.namespaceURI===W && n.localName===name)
const child = (node:Element|undefined,name:string) => node && children(node,name)[0]
const val = (node:Element|undefined) => node?.getAttributeNS(W,"val")
const has = (node:Element,name:string) => node.getElementsByTagNameNS(W,name).length>0
const enabled = (v:string|null|undefined) => v==null || ["1","true","on"].includes(v)
// Keep reports bounded and make a change from one mixture to another
// visible even when the same set of values is still present.
function summarize(values:string[]) {
  const counts = new Map<string,number>()
  for (const value of values) counts.set(value,(counts.get(value) ?? 0)+1)
  if (counts.size===1) return values[0]
  if (!counts.size || counts.size>4) return
  const result = [...counts.keys()].sort().map(v=>counts.get(v)+" × "+v).join(", ")
  return result.length<=256 ? result : undefined
}

// Read effective *line layout*. Do not infer changes from redundant cell
// borders, from unused inside edges, or from XML differences in color/weight.
function borders(rows:Element[][], tableProps:Element[]) {
  const edges = tableProps.map(p=>child(p,"tblBorders"))
  const cells = rows.map(row=>row.map(c=>child(child(c,"tcPr"),"tcBorders")))
  if (tableProps.some(p=>Number(child(p,"tblCellSpacing")?.getAttributeNS(W,"w") ?? 0)!==0) ||
      [...edges,...cells.flat()].some(e=>child(e,"start") || child(e,"end"))) return
  const inherited = new Map(["top","left","bottom","right","insideH","insideV"]
    .map(key=>[key,edges.map(e=>child(e,key)).find(Boolean)]))
  const lines = new Set<string>()
  let all = true, minimal = true, unknown = false
  function boundary(key:string, expected:boolean, a:Element|undefined, b?:Element) {
    const fallback = inherited.get(key)
    const styles = [a,b].filter(Boolean).map(e=>val(e))
    if (!styles.length) styles.push(fallback ? val(fallback) : "nil")
    const normalized = styles.map(s=>s==="none" ? "nil" : s)
    const line = normalized[0]
    if (!line || normalized.some(s=>s!==line) || !/^[a-zA-Z]{1,32}$/.test(line)) {
      unknown = true
      return
    }
    const visible = line!=="nil"
    all &&= visible
    minimal &&= visible===expected
    if (visible) lines.add(line)
  }
  // Opposing cell edges describe one shared line. An explicit cell edge
  // overrides the table default. Leave ambiguous conflicts unverified.
  cells.forEach((row,i)=>row.forEach((cell,j)=>{
    if (!i) boundary("top",true,child(cell,"top"))
    if (!j) boundary("left",false,child(cell,"left"))
    if (i===cells.length-1) boundary("bottom",true,child(cell,"bottom"))
    else boundary("insideH",i===0,child(cell,"bottom"),child(cells[i+1]![j],"top"))
    if (j===row.length-1) boundary("right",false,child(cell,"right"))
    else boundary("insideV",false,child(cell,"right"),child(row[j+1],"left"))
  }))
  if (unknown || lines.size>4) return
  if (!lines.size) return "No borders"
  const layout = all ? "Full grid" : minimal ? rows.length===1 ? "Top and bottom borders" :
    "Top, header and bottom borders" : "Custom borders"
  return lines.size===1 && lines.has("single") ? layout : layout+" ("+[...lines].sort().join(", ")+")"
}

function shading(cells:Element[]) {
  const fills:string[] = []
  for (const cell of cells) {
    const shade = child(child(cell,"tcPr"),"shd")
    const fill = shade?.getAttributeNS(W,"fill")
    if (shade?.hasAttributeNS(W,"themeFill") || !["clear","nil"].includes(val(shade) ?? "clear")) return
    if (val(shade)==="nil" || !fill || fill==="auto") fills.push("No shading")
    else if (/^[0-9a-f]{6}$/i.test(fill)) fills.push("#"+fill.toUpperCase())
    else return
  }
  return summarize(fills)
}

export function tableReader(styles:Document|undefined) {
  const read = paragraphReader(styles)
  const byId = new Map<string,Element|undefined>()
  let defaultId:string|undefined
  for (const style of Array.from(styles?.getElementsByTagNameNS(W,"style") ?? [])) {
    const id = style.getAttributeNS(W,"styleId")
    if (!id || style.getAttributeNS(W,"type")!=="table") continue
    byId.set(id,byId.has(id) ? undefined : style)
    if (style.hasAttributeNS(W,"default") && enabled(style.getAttributeNS(W,"default"))) defaultId = id
  }
  function styleChain(table:Element) {
    const chain:Element[] = []
    let id = val(child(child(table,"tblPr"),"tblStyle")) ?? defaultId
    while (id) {
      const style = byId.get(id)
      if (!style || chain.length>=32 || chain.includes(style)) return
      chain.push(style)
      id = val(child(style,"basedOn")) ?? undefined
    }
    return chain
  }
  const verified = new WeakMap<Element,boolean>()
  function canReadText(table:Element) {
    if (!verified.has(table)) {
      const chain = styleChain(table)
      verified.set(table,!!chain && !chain.some(s=>has(s,"pPr") || has(s,"rPr")))
    }
    return verified.get(table)
  }
  function cellValue(cell:Element,rule:Rule) {
    const values:string[] = []
    for (const p of children(cell,"p")) {
      const actual = read(p,rule)
      if (!actual) return
      values.push(actual)
    }
    return summarize(values)
  }
  return (node:Element,rule:Rule,_header=false):string|undefined=>{
    if (node.localName==="tc") {
      const table = node.parentNode?.parentNode
      if (table?.localName!=="tbl" || !canReadText(table as Element)) return
      return cellValue(node,rule)
    }
    if (node.localName!=="tbl") return
    const styles = styleChain(node)
    if (!styles) return
    const tr = children(node,"tr")
    const rows = tr.map(row=>children(row,"tc"))
    const first = rows[0]
    if (!first?.length || rows.some(row=>row.length!==first.length)) return
    switch (rule.feature) {
      case "repeatHeader": {
        const marker = [tr[0]!,...styles].map(s=>child(child(s,"trPr"),"tblHeader")).find(Boolean)
        if (!marker && styles.some(s=>has(s,"tblHeader"))) return
        return marker && enabled(val(marker)) ? "On" : "Off"
      }
      case "clearHeaderShading":
        if (styles.some(s=>has(s,"shd")) || child(child(node,"tblPr"),"shd")) return
        return shading(first)
      case "tableBorders":
        if (styles.some(s=>has(s,"tcBorders") || children(s,"tblStylePr").some(c=>has(c,"tblBorders")))) return
        return borders(rows,[node,...styles].flatMap(s=>children(s,"tblPr")))
    }
  }
}

type TextRule = Extract<Rule,{feature:"tableText"}>
type Difference = {feature:string, detail:string, before?:string|undefined, after?:string|undefined}
type ReadCell = (node:Element,rule:Rule,header:boolean)=>string|undefined

// Compare corresponding cells before grouping. A header/body swap can change
// every alignment while leaving the table-wide distribution unchanged.
export function compareTableText(before:Element,after:Element,rule:TextRule,header:boolean,
  readBefore:ReadCell,readAfter:ReadCell,overrides?:ReadonlyMap<Element,ReadonlySet<string>>,includeMatches=false):Difference[] {
  const groups = new Map<string,{change:Difference, count:number, scope:string}>()
  const original = children(before,"tr")
  const saved = children(after,"tr")
  const text = rule.value
  for (const [i,row] of original.entries()) {
    const cells = children(saved[i]!,"tc")
    const first = i===0 && header
    for (const [j,cell] of children(row,"tc").entries()) {
      // Same precedence as formatTable, with the original scope retained for the report.
      const scopes = new Map<string,{scope:string,value:unknown}>()
      function include(scope:string,settings:TextRule["value"]["all"]) {
        for (const [feature,value] of Object.entries(settings ?? {})) scopes.set(feature,{scope,value})
      }
      include("Table",text.all)
      if (!first) include("Body",text.body)
      if (!j) include("First column",text.firstColumn)
      if (first) include("Header",text.header)
      for (const [feature,{scope,value}] of scopes) {
        if (overrides?.get(cell)?.has(feature)) continue
        const property = {...rule,feature,value} as Rule
        const from = readBefore(cell,property,header)
        const to = readAfter(cells[j]!,property,header)
        if (!includeMatches && from!==undefined && from===to && !from.startsWith("Mixed")) continue
        const key = JSON.stringify([feature,scope,from,to])
        const match = groups.get(key)
        if (match) match.count++
        else {
          const detail = "Row "+(i+1)+", column "+(j+1)
          groups.set(key,{scope,count:1,change:{feature,detail,before:from,after:to}})
        }
      }
    }
  }
  return [...groups.values()].map(({scope,count,change})=>
    count===1 ? change : {...change,detail:scope+" · "+count+" cells"})
}
