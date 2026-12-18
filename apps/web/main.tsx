import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { Download, LoaderCircle, Trash2, Undo2, ArrowUp } from "lucide-react"
import * as api from "./client.ts"
import { Upload } from "./Upload.tsx"
import { Summary } from "./Summary.tsx"
import "./style.css"

const Preview = lazy(async ()=>({default:(await import("./Preview.tsx")).Preview}))
const progress:Record<string,string> = {
  QUEUED:"Waiting for the document worker", ANALYZING:"Reading structure and requirements",
  FORMATTING:"Applying formatting", VALIDATING:"Checking document integrity", RENDERING:"Preparing previews",
}
const empty:api.Snapshot = {expiresAt:"",filename:null,current:null,job:null,count:0,canUndo:false}
const interrupted = "academy.uploading"
const message = (e:unknown)=>e instanceof api.ApiError ? e.message : "Connection interrupted. Check the local server and try again."

function App() {
  const [session,setSession] = useState<api.Session>()
  const [view,setView] = useState(empty)
  const [busy,setBusy] = useState("Connecting")
  const [error,setError] = useState("")
  const [uploadName,setUploadName] = useState("")
  const [notes,setNotes] = useState("")
  const {job,current,count,canUndo} = view
  const token = session?.token ?? ""
  const failed = job?.state==="FAILED"
  const pending = !!job && !failed
  const locked = !!busy || pending
  const load = useCallback(async (original:boolean)=>{
    const response = await api.artifact(token,current!.id,original?"original-preview":"preview")
    return response.arrayBuffer()
  },[token,current])

  const generation = useRef(0)
  async function refresh(owner:string) {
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
  }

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
    const response = await api.artifact(token,current!.id,pdf?"preview":"download")
    const encoded = response.headers.get("Content-Disposition")?.split("filename*=UTF-8''")[1]
    const blob = await response.blob()
    const link = document.createElement("a")
    link.href = URL.createObjectURL(blob)
    link.download = pdf ? (view.filename ?? "document.docx").replace(/\.docx$/i,"_formatMyWork.pdf")
      : encoded ? decodeURIComponent(encoded) : "document_formatMyWork.docx"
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
      {session && <><span className="mode">{session.provider==="openai"?"OpenAI":"Offline"}</span>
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
        {job.attempts<3 && <button className="quiet" disabled={locked}
          onClick={()=>action("Retrying",()=>api.retry(token,job.id))}>Retry</button>}
      </div>}
      {session && !job && !current && <Upload live={session.provider==="openai"} disabled={locked}
        start={(...files)=>void action("Checking manuscript",()=>start(...files))}/>}
      {current && <>
        <div className="result-bar">
          <h1>{view.filename ?? "Document preview"}</h1>
          <button className="quiet" disabled={!!busy} onClick={()=>action("Downloading",()=>download(true))}>
            <Download size={17}/> Download PDF
          </button>
          <button className="primary" disabled={!!busy} onClick={()=>action("Downloading",()=>download())}>
            <Download size={17}/> Download DOCX
          </button>
        </div>
        <div className="workspace">
          <div className="viewer">
            <Suspense fallback={<p>Loading viewer…</p>}><Preview load={load} key={current.id}/></Suspense>
            <p>Both downloads are watermark-free. The PDF uses the preview layout. Fonts and page breaks may differ in Word. Check the PDF before submitting.</p>
          </div>
          <aside>
            <form className="panel changes" onSubmit={e=>{
              e.preventDefault()
              void action("Submitting changes",async ()=>{
                await api.submit(token,{currentId:current.id,notes:notes.trim()})
                setNotes("")
              })
            }}>
              <div className="usage"><strong>Corrections applied: {count}/10</strong>
                <button type="button" className="quiet" disabled={locked || !canUndo} onClick={()=>{
                  if (confirm("Undo the latest change? All changes from your last request will be lost. Your change count will stay the same."))
                    void action("Restoring document",()=>api.undo(token,current.id))
                }}><Undo2 size={16}/>Undo</button>
              </div>
              <p>Files expire <time dateTime={view.expiresAt}>{new Date(view.expiresAt).toLocaleString(undefined,
                {dateStyle:"medium",timeStyle:"short"})}</time> (local time).</p>
              <p>{count >= 10 ? "All corrections used. You can still download your files or undo a correction."
                : "Each successful follow-up request counts once. Undo keeps the count."}</p>
              <label htmlFor="changes">Request changes</label>
              <textarea id="changes" rows={3} disabled={locked || count>=10} maxLength={100000} value={notes}
                onChange={e=>setNotes(e.target.value)} placeholder="Describe the formatting you want…"/>
              <button className="primary" disabled={!notes.trim() || locked || count>=10}>Apply changes <ArrowUp size={17}/></button>
            </form>
            <div className="panel"><Summary key={current.id} report={current.report}/></div>
          </aside>
        </div>
      </>}
    </main>
  </>
}

const Usage = lazy(()=>import("./Usage.tsx"))
const admin = location.pathname.replace(/\/$/,"")==="/usage"
createRoot(document.getElementById("root")!).render(admin ? <Suspense><Usage/></Suspense> : <App/>)
