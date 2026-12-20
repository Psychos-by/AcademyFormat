import { profileFor } from "@academy/instructions/catalog"
import { useState } from "react"
import type { Rule } from "@academy/core"
import "./summary.css"

export type Report = {
  standard?: {id:string,version:string,checks:Record<string,string[]>,sources:{url:string,label:string}[]}
  error?: string
  stage?: string
  rules: Rule[]
  assignments: { id: string, role: string }[]
  classification?: { id: string, section: string | null, blockRole: string }[]
  outline: { id: string, kind: string, text?: string, protected?: boolean }[]
  decisions: { target: string, feature: string, candidates: Rule[], ruleId: string | null, reason: string }[]
  guides: { sourceId: string, filename: string }[]
  guideWarnings: { page: number }[][]
  documentWarnings: { target: string, reason: string }[]
  warnings: { source: Rule["source"], reason: string }[]
  unknown: string[]
  skipped: { target: string, reason: string }[]
  unmatched: Rule[]
  unsupported: string[]
  sparsePages?: number[]
  missingFonts: string[]
}

function label(key: string) {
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

// A manuscript can have thousands of identical rules or unclassified blocks.
function Rows({ items }: { items: string[] }) {
  const [limit, setLimit] = useState(8)
  return <>
    <ul>{items.slice(0, limit).map((text, i) => <li key={i}>{text}</li>)}</ul>
    {items.length > limit && <button type="button" onClick={() => setLimit(limit + 50)}>Show more ({items.length - limit})</button>}
  </>
}

export function Summary({ report }: { report: Report }) {
  const roles = new Map(report.assignments.map(a => [a.id, a.role]))
  const blocks = new Map(report.outline.map((b, i) => [b.id,
    label(b.kind) + " · block " + (i + 1) + (b.text ? " — " + b.text : "")]))
  const outline = new Map(report.outline.map(b=>[b.id,b]))
  const structure:string[] = []
  const counts = new Map<string,number>()
  for (const {id,section,blockRole} of report.classification ?? []) {
    const block = outline.get(id)
    if (!block || block.protected || !section) continue
    const name = section==="body" ? "Main text" : label(section)
    if (blockRole==="paragraph") counts.set(name,(counts.get(name) ?? 0)+1)
    if (/^heading[123]$/.test(blockRole)) structure.push(name+" · "+label(blockRole)+" — "+(block.text ?? ""))
  }
  const guides = new Map(report.guides.map(g => [g.sourceId, g.filename]))
  function source(s: Rule["source"]) {
    switch (s.kind) {
      case "guide": return (guides.get(s.sourceId) ?? "Guide") + " · " + s.blockId.replaceAll("-", " ")
      case "note": return "Your instructions · line " + s.line
      case "preset": return (profileFor(s.sourceId)?.label ?? s.sourceId) + " · " + s.version
      case "override": return "Your adjustment"
    }
  }
  const heading = (target: string, feature: string) => label(roles.get(target) ?? target) + " · " + label(feature).toLowerCase()
  const grouped = new Map<string, number>()
  for (const r of report.rules) {
    const text = heading(r.target, r.feature) + " — " + format(r.feature, r.value) + "\n" + source(r.source)
    grouped.set(text, (grouped.get(text) ?? 0) + 1)
  }
  const settings = Array.from(grouped, ([text, count]) => text + (count > 1 ? " · " + count + " blocks" : ""))
  const choices = new Set(report.decisions.map(d => [
    heading(d.target, d.feature) + (d.ruleId ? "" : " unchanged"),
    ...d.candidates.map(c => (c.ruleId === d.ruleId ? "Selected " : "") + format(c.feature, c.value) + " · " + source(c.source)),
    d.reason,
  ].join("\n")))
  const notices = new Set([
    ...(report.sparsePages?.length ? ["Check page breaks on pages with little text · "+report.sparsePages.join(", ")] : []),
    ...report.missingFonts.map(font => "Preview may substitute " + font + "."),
    ...report.guideWarnings.flatMap((warnings, i) => warnings.map(w =>
      report.guides[i]?.filename + " · page " + w.page + " had no readable text.")),
    ...report.warnings.map(w => source(w.source) + " — " + w.reason),
    ...report.documentWarnings.map(w => w.reason === "toc-refresh-required"
      ? "Refresh the table of contents in Word to update page numbers."
      : label(w.reason) + " left unchanged · " + blocks.get(w.target)),
    ...report.skipped.map(s => (s.reason === "protected" ? "Protected" : "Header unconfirmed") + " · " + blocks.get(s.target)),
    ...report.unmatched.map(r => "No match for " + heading(r.target, r.feature) + " · " + source(r.source)),
  ])
  return <section className="format-summary">
    <h2>Formatting summary</h2>
    {report.standard && <div className="standard">
      <strong>{profileFor(report.standard.id)?.label ?? report.standard.id} · {report.standard.version}</strong>
      <p>Base settings can be overridden. {profileFor(report.standard.id)?.description}</p>
      <details>
        <summary>Manual checks for this standard</summary>
        <p>These are reference guidelines. The app has not verified them. Follow your assignment when it differs.</p>
        {Object.entries(report.standard.checks).map(([topic,items])=>
          <details key={topic}><summary>{topic}</summary><Rows items={items}/></details>)}
        {report.standard.sources.map(s=><p key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.label}</a></p>)}
      </details>
    </div>}
    {(structure.length>0 || counts.size>0) && <details>
      <summary>Document structure</summary>
      {counts.size>0 && <p>Ordinary paragraphs by section<br/>
        {[...counts].map(([name,n])=>name+" ("+n+")").join(" · ")}</p>}
      {structure.length>0 && <Rows items={structure} />}
    </details>}
    {settings.length ? <Rows items={settings} /> : <p>No formatting rules applied.</p>}
    {choices.size > 0 && <><h3>Conflicting instructions</h3><Rows items={[...choices]} /></>}
    {notices.size > 0 && <><h3>Check before submitting</h3><Rows items={[...notices]} /></>}
    {report.unknown.length > 0 && <details>
      <summary>Unclassified blocks ({report.unknown.length})</summary>
      <p>No direct rules applied to these blocks.</p>
      <Rows items={report.unknown.map(id => blocks.get(id) ?? id)} />
    </details>}
    {guides.size > 0 && <details>
      <summary>Guidelines ({guides.size})</summary>
      <Rows items={[...guides.values()]} />
    </details>}
    <p>Unsupported features include {report.unsupported.map(key => label(key).toLowerCase()).join(", ")}.</p>
  </section>
}
