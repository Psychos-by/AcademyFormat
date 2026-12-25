import type { Catalog } from "./client.ts"
import { Offer } from "./Payment.tsx"
import { profiles } from "@academy/instructions/catalog"
import { useState } from "react"
import { ArrowRight, BookOpen, FileText, LockKeyhole, X } from "lucide-react"

function Files({label, files, change, multiple=false}:{
  label:string,files:File[],change:(files:File[])=>void,multiple?:boolean
}) {
  const Icon = multiple ? BookOpen : FileText
  function select(list:FileList) {
    const chosen = Array.from(list)
    if (chosen.length) change(multiple ? [...files,...chosen] : chosen)
  }
  return <div className="file-group">
    <strong>{label}</strong>{multiple && <small>Optional</small>}
    <label className="drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{
      e.preventDefault()
      if (!e.currentTarget.querySelector("input:disabled")) select(e.dataTransfer.files)
    }}>
      <input type="file" aria-label={label} multiple={multiple} accept={multiple?".docx,.pdf,.txt":".docx"}
        onChange={e=>{ if(e.target.files) select(e.target.files); e.target.value="" }}/>
      <span className="tile"><Icon size={23}/></span>
      <span><b>{multiple?"Add guidelines":"Choose manuscript"}</b> or drop here</span>
      <span>{multiple?"DOCX, PDF or TXT · 10 MB each":"DOCX · up to 25 MB"}</span>
    </label>
    {files.map((file,i)=><div className="file" key={i}>
      <span>{file.name}</span><button type="button" className="quiet" aria-label={"Remove "+file.name}
        onClick={()=>change(files.filter((_,index)=>index!==i))}><X size={16}/></button>
    </div>)}
  </div>
}

export function Upload({live,disabled,start,catalog}:{
  catalog:Catalog|null|undefined,
  live:boolean, disabled:boolean, start:(doc:File,guides:File[],notes:string,preset:string)=>void
}) {
  const [docs,setDocs] = useState<File[]>([])
  const [guides,setGuides] = useState<File[]>([])
  const [preset,setPreset] = useState("")
  const [notes,setNotes] = useState("")
  const issue = docs.length>1 ? "Choose only one manuscript." : guides.length>20 ? "Choose up to 20 guidelines." : ""
  return <form className="upload" onSubmit={e=>{
    e.preventDefault()
    if (docs[0]) start(docs[0],guides,notes.trim(),preset)
  }}>
    <h1>Format your thesis or paper</h1>
    <p>Upload a Word document and choose a standard, attach guidelines or write instructions.</p>
    <Offer catalog={catalog}/>
    <fieldset className="panel" disabled={disabled}>
      <div className="files">
        <Files label="Manuscript" files={docs} change={setDocs}/>
        <Files label="Guidelines" files={guides} change={setGuides} multiple/>
      </div>
      {issue && <p role="alert">{issue}</p>}
      <label htmlFor="standard"><strong>Formatting standard</strong><small>Optional</small></label>
      <select id="standard" value={preset} onChange={e=>setPreset(e.target.value)} aria-describedby="standard-help">
        <option value="">No standard selected</option>
        {profiles.map(p=><option key={p.id} value={p.id}>{p.option}</option>)}
      </select>
      <p id="standard-help">Guidelines, instructions and later corrections override the standard.</p>
      <label htmlFor="instructions"><strong>Instructions</strong></label>
      <textarea id="instructions" rows={4} maxLength={100000} value={notes} onChange={e=>setNotes(e.target.value)}
        placeholder="For example, use 12 pt body text and minimal table borders."/>
      <div className="privacy"><LockKeyhole size={17}/><div>
        {live ? "OpenAI receives excerpts from your document, guidelines and requests to identify structure and formatting rules. Its own retention policies apply."
          : "Offline mode uses simulated responses. No content is sent to OpenAI."}
        {" "}Files expire 14 days after the session starts. Bookmarks work in this browser profile until then. You can delete the session at any time.
      </div></div>
      <button className="primary" disabled={!!issue || !docs.length || !(preset || guides.length || notes.trim())}>
        Format document <ArrowRight size={18}/>
      </button>
    </fieldset>
  </form>
}
