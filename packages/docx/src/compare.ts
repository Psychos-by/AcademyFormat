import { captionRoles, type FormattingComparison, type Operation, type Rule } from "@academy/core"
import type { Element } from "@xmldom/xmldom"
import { paragraphReader } from "./compareParagraph.ts"
import { compareTableText, tableReader } from "./compareTable.ts"
import { W, type readPackage } from "./package.ts"
import { paginationValue } from "./pagination.ts"
import { sectionValue } from "./section.ts"

type Package = Awaited<ReturnType<typeof readPackage>>
type Item = FormattingComparison["items"][number]
type BlockPair = {
  id:string
  role:string
  protected:boolean
  before:Element
  after:Element
  tableId?:string
  confirmedHeader?:boolean
  position?:{row:number,column:number}
}

const categoryNames = {
  paragraph:"Paragraph", heading:"Heading", table:"Table", caption:"Caption",
  pageSetup:"Section", footnote:"Footnote", reference:"Reference",
}
const sections = new Map([
  ["introduction","Introduction"],["body","Main text"],["conclusions","Conclusions"],
  ["appendix","Appendix"],["abstract","Abstract"],["quote","Quote"],["list","List"],
])

function categoryOf({role,before}:BlockPair):Item["category"] {
  if (before.localName==="tbl" || before.localName==="tc") return "table"
  if (before.localName==="sectPr") return "pageSetup"
  if (before.localName==="footnote") return "footnote"
  if (captionRoles.has(role)) return "caption"
  if (/^heading[123]$/.test(role)) return "heading"
  if (role==="bibliography") return "reference"
  return "paragraph"
}

function reader(pkg:Package) {
  const styles = pkg.docs.get("word/styles.xml")
  const paragraph = paragraphReader(styles)
  const table = tableReader(styles)
  return (node:Element,rule:Rule,header:boolean):string|undefined=>{
    switch (node.localName) {
      case "tbl":
      case "tc": return table(node,rule,header)
      case "sectPr": return rule.feature==="pageNumbering" || rule.feature==="refreshToc"
        ? paginationValue(pkg,rule.feature) : sectionValue(node,rule.feature)
      case "footnote": {
        const values = new Set(Array.from(node.getElementsByTagNameNS(W,"p"),p=>paragraph(p,rule)))
        if (values.has(undefined) || !values.size) return
        return values.size===1 ? values.values().next().value : "Mixed"
      }
      case "p": return paragraph(node,rule)
    }
  }
}

function prefix(node:Element) {
  if (node.getElementsByTagNameNS(W,"tab").length) return "Tab"
  const spaces = /^ +/.exec(node.getElementsByTagNameNS(W,"t")[0]?.textContent ?? "")
  return spaces ? spaces[0].length+" spaces" : "None"
}

// Only called after byte-level validation and protected XML checks. Rule targets
// identify where to look. Neither the target count nor the requested values
// establish that a formatting change actually occurred.
export function compareFormatting(original:Package,saved:Package,pairs:BlockPair[],
  operations:readonly Operation[],inserted:boolean):FormattingComparison {
  const byId = new Map(pairs.map(p=>[p.id,p]))
  const items = new Map<string,Item>()
  const counters = new Map<string,number>()
  for (const pair of pairs) {
    if (pair.tableId || pair.before.localName==="drawing" || (pair.protected && pair.before.localName==="p")) continue
    const category = categoryOf(pair)
    const section = category==="paragraph" ? sections.get(pair.role) : undefined
    const label = (section ? section+" · " : "")+categoryNames[category]
    const n = (counters.get(label) ?? 0)+1
    counters.set(label,n)
    items.set(pair.id,{id:pair.id,category,location:label+" "+n,changes:[]})
  }

  const before = reader(original), after = reader(saved)
  const overrides = new Map<Element,Set<string>>()
  for (const {rule} of operations) {
    const pair = byId.get(rule.target)!
    if (!pair.tableId) continue
    const keys = overrides.get(pair.before) ?? new Set<string>()
    keys.add(rule.feature)
    overrides.set(pair.before,keys)
  }
  const unknown = new Map<string,number>()
  const checks:NonNullable<FormattingComparison["checks"]> = []
  let unverified = 0
  for (const {rule,removeBreakId,normalizeIndent} of operations) {
    const pair = byId.get(rule.target)!
    const item = items.get(pair.tableId ?? pair.id)!
    const header = byId.get(item.id)?.confirmedHeader===true
    const cell = pair.position
    const check:typeof checks[number] = {ruleId:rule.ruleId,status:"inapplicable"}
    checks.push(check)
    function record(feature:string,from?:string,to?:string,detail?:string) {
      if (from===undefined || to===undefined || (from===to && /^(?:Mixed(?: |$)|Custom borders)/.test(from))) {
        // A missing baseline alone gives the student nothing to fix.
        if (to===undefined || /^(?:Mixed(?: |$)|Custom borders)/.test(to)) check.status = "unconfirmedOutput"
        else if (check.status!=="unconfirmedOutput") check.status = "unverified"
        unverified++
        unknown.set(feature,(unknown.get(feature) ?? 0)+1)
      } else if (from!==to) {
        if (check.status==="inapplicable" || check.status==="unchanged") check.status = "changed"
        item.changes.push({feature,before:from,after:to,source:rule.source,
          ...(detail ? {detail} : cell ? {detail:"Row "+cell.row+", column "+cell.column} : {})})
      } else if (check.status==="inapplicable") check.status = "unchanged"
    }
    if (rule.feature==="insertToc") {
      if (inserted) record(rule.feature,"Missing","Editable field")
      continue
    }
    if (rule.feature==="tableText") {
      for (const change of compareTableText(pair.before,pair.after,rule,header,before,after,overrides,true))
        record(change.feature,change.before,change.after,change.detail)
      continue
    }
    if (removeBreakId) record("manualPageBreak","Present","Removed")
    if (normalizeIndent) record("manualIndent",prefix(pair.before),prefix(pair.after))
    record(rule.feature,before(pair.before,rule,header),after(pair.after,rule,header))
  }
  return {checks,items:Array.from(items.values()).filter(item=>item.changes.length>0),unverified,
    ...(unverified ? {unverifiedByFeature:Object.fromEntries(unknown)} : {})}
}
