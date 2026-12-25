import { lazy, Suspense, useMemo, useCallback, useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { CircleCheck, Download, LoaderCircle, Trash2, Undo2, ArrowUp } from "lucide-react"
import * as api from "./client.ts"
import { Checkout } from "./Payment.tsx"
import { Upload } from "./Upload.tsx"
import { Summary, Outcome, results } from "./Summary.tsx"
import "./style.css"

const Preview = lazy(async ()=>({default:(await import("./Preview.tsx")).Preview}))
const progress:Record<string,string> = {
  QUEUED:"Waiting for the document worker", ANALYZING:"Reading structure and requirements",
  FORMATTING:"Applying formatting", VALIDATING:"Checking document integrity", RENDERING:"Preparing previews",
}
const empty:api.Snapshot = {expiresAt:"",filename:null,current:null,job:null,count:0,canUndo:false,paid:false}
const interrupted = "academy.uploading"
const message = (e:unknown)=>e instanceof api.ApiError ? e.message : "Connection interrupted. Check the local server and try again."

function App() {
  const [catalog,setCatalog] = useState<api.Catalog|null>()
  useEffect(()=>{ api.catalog().then(setCatalog).catch(()=>setCatalog(null)) },[])
  const [session,setSession] = useState<api.Session>()
  const [view,setView] = useState(empty)
  const [busy,setBusy] = useState("Connecting")
  const [error,setError] = useState("")
  const [uploadName,setUploadName] = useState("")
  const [notes,setNotes] = useState("")
  const {job,current,count,canUndo,paid} = view
  const result = useMemo(()=>current && results(current.report),[current])
  const token = session?.token ?? ""
  const failed = job?.state==="FAILED"
  const pending = !!job && !failed
  const processing = !!busy || pending
  const editsDisabled = processing || !paid || count>=10
  const load = useCallback(async (original:boolean)=>{
    const response = await api.artifact(token,current!.id,original?"original-preview":"preview")
    return response.arrayBuffer()
  },[token,current])

  const resultTitle = useRef<HTMLHeadingElement>(null)
  useEffect(()=>{
    // A follow-up can be submitted far below the summary on a phone.
    // Return to the updated result only when the selected revision changes.
    if (!current?.id) return
    window.scrollTo(0,0)
    resultTitle.current?.focus({preventScroll:true})
  },[current?.id])

  const generation = useRef(0)
  const refresh = useCallback(async (owner:string)=>{
    const epoch = ++generation.current
    try {
      const status = await api.snapshot(owner,current)
      if (epoch!==generation.current) return
      if (!status.current && !status.job && sessionStorage.getItem(interrupted)) {
        // A tab reload during file transfer cannot recover browser File objects.
        await api.remove(owner)
        sessionStorage.removeItem(interrupted)
        setSession(await api.connect())
        setError(previous=>previous || "Upload interrupted. Please choose the files again.")
      } else sessionStorage.removeItem(interrupted)
      setView(status)
    } catch (e) {
      if (epoch!==generation.current) return
      if (e instanceof api.ApiError && e.status===404) {
        api.forget()
        sessionStorage.removeItem(interrupted)
        setSession(undefined)
        setView(empty)
        setNotes("")
        setError("The previous session has ended. Start again with a new upload.")
        try { setSession(await api.connect()) }
        catch (error) { setError(message(error)) }
      } else setError(message(e))
    }
  },[current])
  const refreshPayment = useCallback(()=>void refresh(token),[refresh,token])

  async function connect() {
    setError("")
    setBusy("Connecting")
    try {
      const next = await api.connect()
      setSession(next)
      await refresh(next.token)
    } catch(e) {
      if (e instanceof api.ApiError && e.status===404) {
        api.forget()
        setSession(undefined)
        setView(empty)
        setError("This bookmark has expired, was deleted or belongs to another browser profile.")
        try { setSession(await api.connect()) }
        catch (error) { setError(message(error)) }
      } else setError(message(e))
    }
    finally { setBusy("") }
  }
  useEffect(()=>{ void connect() },[])
  useEffect(()=>{
    if (!pending || busy || error) return
    const id = setTimeout(()=>void refresh(token),700)
    return ()=>clearTimeout(id)
  },[view,busy,error])

  async function action(label:string,run:()=>Promise<unknown>) {
    generation.current++
    setError("")
    setBusy(label)
    try { await run() }
    catch (e) { setError(message(e)) }
    finally {
      await refresh(token)
      setBusy("")
    }
  }
  async function start(doc:File,guides:File[],instructions:string,preset:string) {
    setUploadName(doc.name)
    sessionStorage.setItem(interrupted,"1")
    const ids:string[] = []
    const errors:string[] = []
    await api.upload(token,doc,true)
    for (const [i,file] of guides.entries()) {
      setBusy("Checking guidelines "+(i+1)+" of "+guides.length)
      try { ids.push(await api.upload(token,file,false)) }
      catch(e) {
        if (!(e instanceof api.ApiError) || ![400,413].includes(e.status)) throw e
        errors.push(e.message)
      }
    }
    if (errors.length) throw new api.ApiError(400,errors.join("\n"))
    await api.submit(token,{guides:ids,...(preset && {preset}),...(instructions && {notes:instructions})})
  }
  async function download(pdf=false) {
    const response = await api.artifact(token,current!.id,pdf?"download-pdf":"download")
    const encoded = response.headers.get("Content-Disposition")?.split("filename*=UTF-8''")[1]
    const blob = await response.blob()
    const link = document.createElement("a")
    link.href = URL.createObjectURL(blob)
    link.download = encoded ? decodeURIComponent(encoded) : (pdf ? "document.pdf" : "document.docx")
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }
  async function clear() {
    if (!confirm("Delete this session and its files? This cannot be undone.")) return
    generation.current++
    setBusy("Deleting session")
    try {
      await api.remove(token)
      location.reload()
    } catch(e) { setError(message(e)); setBusy("") }
  }
  const status = busy || (!error && pending && (progress[job.state] ?? "Processing document"))
  return <>
    {status && <div className="processing" role="status">
      <LoaderCircle aria-hidden className="spinner" size={40}/>
      <strong>{status}…</strong>
      <span>{view.filename || uploadName}</span>
    </div>}
    <header inert={!!status} className="top"><div className="brand"><img src="/mark.svg" alt=""/>Format My Work</div>
      {session && <>{!current && <span className="mode">{session.provider==="openai"?"OpenAI":"Offline"}</span>}
        <button className="quiet" disabled={!!busy} onClick={clear}><Trash2 size={16}/>Delete session</button></>}
    </header>
    <main inert={!!status}>
      {error && <div className="notice" role="alert">{error}
        {session && !pending ? <button className="quiet" onClick={()=>setError("")}>Dismiss</button> :
          <button className="quiet" onClick={connect} disabled={!!busy}>Reconnect</button>}</div>}
      {failed && <div role="alert" className="notice">
        {job.report.error ?? "Processing failed"}{job.report.error==="Revision failed" && job.report.stage && " during "+job.report.stage}.
        {current ? " Your current result is unchanged." : job.attempts<3
          ? " You can retry without uploading again." : " No retries left. Delete this session to start over."}
        {job.attempts<3 && <button className="quiet" disabled={processing || (!!current && !paid)}
          onClick={()=>action("Retrying",()=>api.retry(token,job.id))}>Retry</button>}
      </div>}
      {session && !job && !current && <Upload catalog={catalog} live={session.provider==="openai"} disabled={processing}
        start={(...files)=>void action("Checking manuscript",()=>start(...files))}/>}
      {current && result && <div className="results">
        <section className="result-name">
          <span><CircleCheck size={16} aria-hidden/> {view.filename} {current.report.pages && " · "+current.report.pages+(current.report.pages===1?" page":" pages")}</span>
          <h1 ref={resultTitle} tabIndex={-1}>Your document is ready</h1>
          <Outcome result={result}/>
        </section>
        <aside className="panel downloads" aria-label="Download files">
          <h2>Word + PDF</h2>
          <p>{paid ? "Both files are watermark-free." : "One payment unlocks watermark-free downloads and 10 follow-up requests."}</p>
          {!processing && <Checkout key={token} paid={paid} token={token} catalog={catalog} expiresAt={view.expiresAt}
            refresh={refreshPayment}/>}
          <button className="primary" disabled={processing || !paid} onClick={()=>action("Downloading",()=>download())}>
            <Download size={17}/> Download DOCX
          </button>
          <button className="quiet" disabled={processing || !paid} onClick={()=>action("Downloading",()=>download(true))}>
            <Download size={17}/> Download PDF
          </button>
        </aside>
        <Suspense fallback={<p>Loading preview…</p>}><Preview load={load} key={current.id}/></Suspense>
        <Summary key={current.id} result={result}/>
        <form className="panel changes" onSubmit={e=>{
          e.preventDefault()
          if (editsDisabled) return
          void action("Submitting changes",async ()=>{
            await api.submit(token,{currentId:current.id,notes:notes.trim()})
            setNotes("")
          })
        }}>
          <div className="usage"><strong>Follow-up requests used: {count}/10</strong>
            <button type="button" className="quiet" disabled={processing || !paid || !canUndo} onClick={()=>{
              if (confirm("Undo the latest change? All changes from your last request will be lost. Your change count will stay the same."))
                void action("Restoring document",()=>api.undo(token,current.id))
            }}><Undo2 size={16}/>Undo</button>
          </div>
          <label htmlFor="changes">Request changes</label>
          <textarea key={current.id} id="changes" rows={3} disabled={editsDisabled} maxLength={100000} value={notes}
            onChange={e=>{
              const field = e.currentTarget
              field.style.height = "auto"
              field.style.height = field.scrollHeight+2+"px"
              setNotes(field.value)
            }} placeholder={paid ? "Describe the formatting you want…" : "Unlock this document to request changes."}/>
          <button className="primary" disabled={!notes.trim() || editsDisabled}>Apply changes <ArrowUp size={17}/></button>
          <p>Files expire <time dateTime={view.expiresAt}>{new Date(view.expiresAt).toLocaleString(undefined,
            {dateStyle:"medium",timeStyle:"short"})}</time> (local time).</p>
          <p>{!paid ? "Changes and Undo require payment." : count >= 10 ? "All follow-up requests used. You can still download your files or undo a correction."
            : "Only successful requests count. Undo keeps the count."}</p>
        </form>
      </div>}
    </main>
  </>
}

const Usage = lazy(()=>import("./Usage.tsx"))
const admin = location.pathname.replace(/\/$/,"")==="/usage"
createRoot(document.getElementById("root")!).render(admin ? <Suspense><Usage/></Suspense> : <App/>)
