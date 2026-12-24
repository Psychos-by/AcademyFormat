import { ArrowRight, Check as CheckIcon, ChevronDown, CircleAlert } from "lucide-react"
import type { FormattingComparison, Rule } from "@academy/core"
import "./summary.css"

export type Report = {
  comparison?: FormattingComparison
  titleStatus?: "none"|"review"|"detected"
  pages?: number
  error?: string
  stage?: string
  rules: Rule[]
  assignments: { id: string, role: string }[]
  outline: { id: string, kind: string, parentId?:string, text?:string }[]
  guides: { sourceId: string, filename: string }[]
  guideWarnings: { page: number }[][]
  documentWarnings: { target: string, reason: string }[]
  warnings: { source: Rule["source"], reason: string }[]
  skipped: { target: string, reason: string }[]
  unmatched: Rule[]
  sparsePages?: number[]
  missingFonts: string[]
}

const terms:Record<string,string> = {
  firstLineMm:"First-line indent",keepWithNext:"Keep with next paragraph",dataTable:"Table",
  pageBreakBefore:"Start on a new page",tableText:"Cell text",refreshToc:"Update contents",insertToc:"Table of contents",
  "toc-manual":"Check the existing contents in Word. We found a possible manual list and left it in place.",
  "toc-ambiguous":"Add the table of contents in Word. We couldn’t verify the headings, placement or page numbering.",
  "protected-layout":"Check tables with a custom layout. Their formatting was preserved.",
  "nested-table":"Check nested tables. Their formatting was preserved.",
}
function label(key: string) {
  if (terms[key]) return terms[key]
  return key.replace(/(Pt|Mm)$/, "").replace(/([A-Z0-9])/g, " $1").replaceAll("-", " ")
    .toLowerCase().replace(/^./, c => c.toUpperCase())
}

function format(key: string, value: unknown): string {
  if (typeof value === "boolean") return value ? "On" : "Off"
  if (typeof value === "number") return value + (key.endsWith("Pt") ? " pt" : key.endsWith("Mm") ? " mm" : "")
  if (typeof value !== "object" || !value) return String(value)
  if (key === "lineSpacing" && "mode" in value && "value" in value) {
    return value.mode === "multiple" ? value.value + "×" : label(String(value.mode)) + " " + value.value + " pt"
  }
  if (key === "tableBorders") {
    const lines = Object.keys(value).filter(k => Reflect.get(value, k) === "single")
    if (!lines.length) return "None"
    if (lines.length === 7) return "Full grid"
    if (lines.length === 3 && lines.every(k => ["top","bottom","headerBottom"].includes(k)))
      return "Minimal (top, header and bottom)"
    return lines.map(label).join(", ")
  }
  return Object.entries(value).map(([field, setting]) => label(field) + " " + format(field, setting)).join(", ")
}

function presetLabel(id:string) {
  return id==="title-separation" ? "Title page" : id==="inferred" ? "AI-inferred style" : "Selected standard"
}

function describeSource(report:Report) {
  const guides = new Map(report.guides.map(g => [g.sourceId, g.filename]))
  return function source(s: Rule["source"]) {
    switch (s.kind) {
      case "guide": return (guides.get(s.sourceId) ?? "Guide") + (s.page ? " · page "+s.page : "")
      case "note": return "Your instructions · line " + s.line
      case "preset": return presetLabel(s.sourceId)
      case "override": return "Your adjustment"
    }
  }
}

function reviewItems(report:Report) {
  const source = describeSource(report)
  const warned = new Set(report.documentWarnings.map(w=>w.target))
  const title = new Set(report.assignments.filter(a=>a.role==="titlePage").map(a=>a.id))
  const outline = new Map(report.outline.map(b=>[b.id,b]))
  const skip = new Map<string,Set<string>>()
  function record(id:string,reason:string) {
    if (title.has(id)) return
    const targets = skip.get(reason) ?? new Set<string>()
    targets.add(id)
    skip.set(reason,targets)
  }
  for (const w of report.documentWarnings) {
    if (w.reason!=="toc-refresh-required") record(w.target,label(w.reason))
  }
  for (const {id,role} of report.assignments) {
    if (role!=="unknown" || warned.has(id)) continue
    const block = outline.get(id)
    if (!block || block.parentId) continue
    if (block.kind==="paragraph" && block.text?.trim())
      record(id,"Check paragraph formatting in Word. We skipped paragraphs whose purpose was unclear.")
    if (block.kind==="table")
      record(id,"Check table formatting in Word. We skipped tables whose purpose was unclear.")
  }
  for (const s of report.skipped) {
    // Paragraphs in table cells are intentionally excluded from the prose pass.
    const parentId = outline.get(s.target)?.parentId
    if (parentId && outline.get(parentId)?.kind==="cell") continue
    if (s.reason==="protected" && warned.has(s.target)) continue
    record(s.target,s.reason==="protected" ? "Check protected content in Word. Its formatting was preserved."
      : "Check table headers in Word. We couldn’t identify the header row.")
  }
  const notices = new Set([
    ...(report.rules.some(r=>r.source.kind==="preset" && r.source.sourceId==="inferred")
      ? ["AI estimated this style’s formatting. Check the applied settings against your style guide."] : []),
    ...(report.titleStatus==="review" ? ["Check the title page separation in Word. We couldn’t safely confirm where the next page should start."] : []),
    ...((report.titleStatus ? report.titleStatus!=="none" : title.size) ? ["Check the title page in Word against your institution’s formatting requirements."] : []),
    ...(report.documentWarnings.some(w=>w.reason==="toc-refresh-required") ?
      ["Refresh the table of contents in Word to update page numbers."] : []),
    ...(report.sparsePages?.length ? ["Check page breaks on pages with little text · "+report.sparsePages.join(", ")] : []),
    ...report.missingFonts.map(font => "Preview may substitute " + font + "."),
    ...report.guideWarnings.flatMap((warnings, i) => warnings.map(w =>
      report.guides[i]?.filename + " · page " + w.page + " had no readable text.")),
    ...report.warnings.map(w => source(w.source) + " — " + w.reason),
    ...Array.from(skip,([reason,ids])=>ids.size>1 ? reason+" ("+ids.size+")" : reason),
  ])
  return [...notices]
}

type Item = FormattingComparison["items"][number]
const names = {paragraph:"paragraph",heading:"heading",table:"table",caption:"caption",
  pageSetup:"page setup",footnote:"footnote",reference:"reference"}
type Status = NonNullable<FormattingComparison["checks"]>[number]["status"]
type Check = {source:string, description:string, states:Set<Status>}

export function results(report:Report) {
  const roles = new Map(report.assignments.map(a=>[a.id,a.role]))
  const guides = new Map(report.guides.map(g=>[g.sourceId,g.filename]))
  const rules = new Map(report.rules.map(r=>[r.ruleId,r]))
  const groups = new Map<string,Check>()
  function add(rule:Rule,state:Status) {
    const s = rule.source
    const source = s.kind==="guide" ? "Guidelines · "+(guides.get(s.sourceId) ?? "Uploaded file")
      : s.kind==="preset" ? presetLabel(s.sourceId) : "Your instructions"
    const role = roles.get(rule.target) ?? (state==="inapplicable" ? rule.target : "document")
    const scope = role==="body" ? "Main text" : role==="unknown" ? "Document" : label(role)
    const description = scope+" · "+label(rule.feature)+" · "+format(rule.feature,rule.value)
    const key = JSON.stringify([source,description])
    const check = groups.get(key) ?? {source,description,states:new Set<Status>()}
    check.states.add(state)
    groups.set(key,check)
  }
  for (const {ruleId,status} of report.comparison?.checks ?? []) {
    const rule = rules.get(ruleId)
    if (rule) add(rule,status)
  }
  for (const rule of report.unmatched) add(rule,"inapplicable")
  const checks = [...groups.values()].sort((a,b)=>priority.indexOf(status(a))-priority.indexOf(status(b)))
  const review = checks.some(c=>status(c)==="Needs review")
  const checked = checks.filter(c=>[...c.states].some(s=>s!=="inapplicable")).length
  return {checks,checked,review,notices:reviewItems(report),comparison:report.comparison}
}

type Result = ReturnType<typeof results>
export function Outcome({result}:{result:Result}) {
  const {comparison,checked,notices,review} = result
  const tasks = notices.length+Number(review)
  const n = comparison?.items.length
  return <div className="stats">
    {n ? <h2><b>{n}</b> {n===1?"item":"items"} formatted</h2> :
      <h2>{!comparison ? "No change report for this version" : comparison.unverified ? "We couldn’t confirm any changes" : "No formatting changes"}</h2>}
    {comparison?.checks && <div><b>{checked}</b> {checked===1?"rule":"rules"} checked</div>}
    {!!tasks && <button onClick={()=>document.getElementById("review")?.focus()}>
      <b>{tasks}</b> to review ↓</button>}
  </div>
}

function groupBy<T,K>(items:T[],key:(item:T)=>K) {
  const groups = new Map<K,T[]>()
  for (const item of items) {
    const k = key(item)
    const group = groups.get(k) ?? []
    group.push(item)
    groups.set(k,group)
  }
  return groups
}

function Fixed() {
  return <strong className="fixed"><CheckIcon size={16} strokeWidth={2.5} aria-hidden/> Fixed</strong>
}

function Improvements({items}:{items:Item[]}) {
  const groups = groupBy(items,i=>i.category)
  return <section className="improvements">
    <h2>What improved</h2>
    <p>Expand a category to compare the original and final formatting.</p>
    <div className="panel">
      {[...groups].map(([category,group])=>{
        const rows = new Map<string,{feature:string,before:string,after:string,ids:Set<string>}>()
        for (const item of group) for (const {feature,before,after} of item.changes) {
          const key = JSON.stringify([feature,before,after])
          const row = rows.get(key) ?? {feature,before,after,ids:new Set<string>()}
          row.ids.add(item.id)
          rows.set(key,row)
        }
        return <details className="improvement" key={category}>
          <summary><span><b>{group.length}</b> {names[category]}{group.length===1?"":"s"}</span>
            <ChevronDown size={20} aria-hidden/>
          </summary>
          {[...rows].map(([key,row])=><div key={key} className="diff">
            <span>{label(row.feature)} · {row.ids.size}</span>
            <span>{row.before} <ArrowRight size={16} aria-label="changed to"/> <strong>{row.after}</strong></span>
            <Fixed/>
          </div>)}
        </details>
      })}
    </div>
  </section>
}

const priority = ["Needs review","Fixed","No change needed","Not relevant"] as const
function status({states}:Check):typeof priority[number] {
  if (states.has("unconfirmedOutput")) return "Needs review"
  if (states.has("changed")) return "Fixed"
  return states.has("unchanged") || states.has("unverified") ? "No change needed" : "Not relevant"
}

const guidance = {
  "Needs review":"In Word, check the settings below against the listed values. Request a change only if they differ.",
  "Fixed":"We confirmed a change in the saved document.",
  "No change needed":"You don’t need to make any edits for these settings.",
  "Not relevant":"No matching content was found. No action is needed.",
}

export function Summary({result}:{result:Result}) {
  const {comparison,checks,notices,review} = result
  function showReview() {
    const list = document.querySelector<HTMLDetailsElement>(".checks")
    if (list) list.open = true
    document.getElementById("review-rules")?.focus()
  }
  return <>
    {!!comparison?.items.length && <Improvements items={comparison.items}/>}
    {(!!notices.length || review) && <section id="review" tabIndex={-1}>
      <h2><CircleAlert aria-hidden size={21}/> Needs attention</h2>
      <ul>{notices.map(text=><li key={text}>{text}</li>)}
        {review && <li>We couldn’t confirm some settings in the finished file. <button onClick={showReview}>See what to check in Word</button></li>}
      </ul>
    </section>}
    {!!checks.length && <details className="panel checks">
      <summary>What we checked</summary>
      {[...groupBy(checks,status)].map(([name,entries])=>
        <section key={name} id={name==="Needs review"?"review-rules":undefined} tabIndex={-1}>
          <h3>{name} · {entries.length}</h3>
          <p>{guidance[name]}</p>
          {[...groupBy(entries,c=>c.source)].map(([source,rows])=><div key={source}>
            <h4>{source}</h4>
            {rows.map(c=><div className="rule" key={c.description}>
              <span>{c.description}</span>
              {name==="Fixed" && <Fixed/>}
            </div>)}
          </div>)}
        </section>)}
    </details>}
  </>
}
