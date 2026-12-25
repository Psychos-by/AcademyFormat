import { useState } from "react"
import { ChevronRight, Search } from "lucide-react"
import type { Store } from "@academy/persistence"
import "./usage.css"

type Report = Awaited<ReturnType<Store["usageReport"]>>
type Revision = NonNullable<Report["revisions"]>[number]
type Total = Revision["total"]
const number = (n:number)=>n.toLocaleString("en-US")
const money = (n:number)=>"$"+(n/1e9).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:9})
const estimate = (t:Total)=>t.unknown===0 ? money(t.cost) :
  t.calls===t.unknown ? "Unknown" : money(t.cost)+" + unknown"
const names:Record<string,string> = {
  inputs:"Read files",structure:"Classify structure",requirements:"Extract requirements",
  resolve:"Resolve conflict",planning:"Plan changes",formatting:"Format document",
  validation:"Validate result",rendering:"Render previews",watermark:"Watermark previews",publication:"Publish result",
}

function Summary({total:t}:{total:Total}) {
  return <>
    <div className="metrics">
      {[["Estimated cost",estimate(t)],["API calls",number(t.calls)],["Total tokens",number(t.input+t.output)],
        ["Input",number(t.input)],["Cache reads",number(t.cached)],["Cache writes",number(t.writes)],["Output",number(t.output)]].map(([label,value])=>
        <div key={label}>{label}<strong>{value}</strong></div>)}
    </div>
    {!!t.unknown && <p role="status">{t.unknown} calls with unknown cost. Token counts include reported usage only.
      {" "}{money(t.reserved)} held against budgets.</p>}
  </>
}

function Breakdown({revision:r,selected}:{revision:Revision,selected:boolean}) {
  return <details className="panel" open={selected}>
    <summary><ChevronRight size={18}/><span><b>{r.initial?"Initial formatting":"Follow-up"}</b>
      {r.current?" · Current":""} · {r.state.toLowerCase()} {selected?" · Selected":""}
      <code>{r.id}</code></span><strong>{r.missing?"Incomplete":estimate(r.total)}</strong></summary>
    {r.steps.length===0 ? <p>No recorded steps for this revision.</p> : <>
      <Summary total={r.total}/>
      <div className="scroll"><table>
        <thead><tr>{["Try","UTC","Step","Source","Outcome","Input","Reads","Writes","Output","Est. USD"].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{r.steps.map((s,i)=><tr key={i}>
          <td>{s.attempt}</td><td>{new Date(s.started).toISOString().slice(5,19).replace("T"," ")}</td>
          <td>{names[s.step]??s.step}</td>
          <td>{s.model??(s.kind==="cache"?"Reused":s.kind)}
            {s.pricing && <small>{s.pricing.version}</small>}</td>
          <td className={s.outcome}>{s.outcome}</td>
          {[s.input,s.cached,s.writes,s.output].map((v,j)=><td key={j}>{v===null?"—":number(v)}</td>)}
          <td>{s.cost===null?"Unknown":money(s.cost)}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </details>
}

export default function Usage() {
  const [key,setKey] = useState("")
  const [job,setJob] = useState("")
  const [report,setReport] = useState<Report>()
  const [selected,setSelected] = useState("")
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState("")
  async function load() {
    setBusy(true)
    setReport(undefined)
    setError("")
    const jobId = job.trim().toLowerCase()
    try {
      const response = await fetch("/api/admin/usage",{method:"POST",cache:"no-store",credentials:"omit",
        headers:{"Content-Type":"application/json",Authorization:"Bearer "+key.trim()},
        body:JSON.stringify(jobId?{jobId}:{})})
      if (!response.ok) {
        setError(response.status===400?"Enter a valid job ID.":"Check the access key and job ID. Deleted or expired jobs are unavailable.")
        return
      }
      setSelected(jobId)
      setReport(await response.json())
    } catch { setError("Could not load usage. Check the API connection.") }
    finally { setBusy(false) }
  }
  return <>
    <header className="top"><div className="brand"><img src="/mark.svg" alt=""/>Format My Work</div>
      <span className="mode">Internal</span></header>
    <main className="meter">
      <h1>AI usage &amp; costs</h1>
      <p>Leave the job ID blank for daily totals. Use the job ID from a bookmark or any revision ID for a document breakdown.</p>
      <form className="panel" onSubmit={e=>{e.preventDefault();void load()}}>
        <label>Access key<input type="password" autoComplete="off" required disabled={busy}
          value={key} onChange={e=>setKey(e.target.value)}/></label>
        <label>Job ID<input placeholder="Optional UUID" autoComplete="off" disabled={busy}
          value={job} onChange={e=>setJob(e.target.value)}/></label>
        <button className="primary" disabled={busy}><Search size={16}/>{busy?"Loading…":"View usage"}</button>
        <button type="button" className="quiet" disabled={busy} onClick={()=>{
          setReport(undefined);setKey("");setJob("");setError("")
        }}>Clear</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {report?.total && <>
        <h2>Document total</h2>
        <p>Includes all revisions, failed attempts and undone changes. Cache reads and writes are included in input. Reused steps make no API call.</p>
        {report.revisions.some(r=>r.missing) && <p role="status">Some attempts have no records. Totals cover recorded steps only.</p>}
        <Summary total={report.total}/>
        {!!report.byTask.length && <div className="panel scroll"><table>
          <thead><tr>{["AI step","API calls","Input","Reads","Writes","Output","Est. USD"].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{report.byTask.map(({step,total:t})=><tr key={step}>
            <td>{names[step]}</td><td>{number(t.calls)}</td><td>{number(t.input)}</td>
            <td>{number(t.cached)}</td><td>{number(t.writes)}</td><td>{number(t.output)}</td><td>{estimate(t)}</td>
          </tr>)}</tbody>
        </table></div>}
        <h2>Revisions <span>({report.revisions.length})</span></h2>
        {report.revisions.map(r=><Breakdown key={r.id} revision={r} selected={r.id===selected}/>)}
      </>}
      {report && <>
        <h2>Daily usage <span>· Last 30 days, UTC</span></h2>
        <p>Across all jobs. Each active document session counts once per day. Costs are estimates from recorded rates.</p>
        {!report.days.length ? <p>No activity recorded yet.</p> :
          <div className="panel scroll"><table><thead><tr>
            {["Day","Sessions","API calls","Input","Reads","Writes","Output","Unknown costs","Est. USD","Avg. / session"].map(h=><th key={h}>{h}</th>)}
          </tr></thead><tbody>{report.days.map(d=><tr key={d.day}>
            <td>{d.day}</td><td>{number(d.documents)}</td><td>{number(d.calls)}</td>
            <td>{number(d.input)}</td><td>{number(d.cached)}</td><td>{number(d.writes)}</td><td>{number(d.output)}</td>
            <td>{d.unknown}</td><td>{estimate(d)}</td><td>{d.unknown?"—":money(d.cost/d.documents)}</td>
          </tr>)}</tbody></table></div>}
      </>}
    </main>
  </>
}
