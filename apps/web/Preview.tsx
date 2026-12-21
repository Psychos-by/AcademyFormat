import { useEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, Minus, Plus, X, type LucideIcon } from "lucide-react"
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist"
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"
import "./preview.css"

GlobalWorkerOptions.workerSrc = workerUrl

function Page({pdf, number, label, retry, small=false}:{
  pdf:PDFDocumentProxy, number:number, label:string, retry:()=>void, small?:boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  useEffect(() => {
    let disposed = false
    let render:RenderTask | undefined
    const target = canvas.current!
    async function draw() {
      const page = await pdf.getPage(number)
      if (disposed) return
      // Render just the visible page at high resolution, bounded even for unusual page sizes.
      const {width, height} = page.getViewport({scale:1})
      const viewport = page.getViewport({scale:Math.min((small?380:2000) / width, (small?540:3600) / height)})
      target.width = Math.ceil(viewport.width)
      target.height = Math.ceil(viewport.height)
      render = page.render({canvas:target, viewport})
      await render.promise
      if (disposed) return
      // Mark the displayed page only. The validated PDF stays byte-for-byte intact.
      const ctx = target.getContext("2d")!
      ctx.save()
      ctx.globalCompositeOperation = "source-over"
      ctx.globalAlpha = 1
      ctx.fillStyle = "rgba(81,70,206,0.30)"
      ctx.strokeStyle = "rgba(255,255,255,0.48)"
      ctx.lineJoin = "round"
      ctx.lineWidth = Math.min(target.width / 220, target.height / 150)
      ctx.textAlign = "center"
      ctx.font = "600 " + Math.min(target.width / 14, target.height / 11) + "px sans-serif"
      for (const fraction of [0.2,0.5,0.8]) {
        ctx.setTransform(1,0,0,1,target.width / 2,target.height * fraction)
        ctx.rotate(-Math.PI / 8)
        ctx.strokeText("FormatMyWork.com",0,0)
        ctx.fillText("FormatMyWork.com",0,0)
      }
      ctx.restore()
      setState("ready")
    }
    draw().catch(() => { if (!disposed) setState("failed") })
    return () => {
      disposed = true
      render?.cancel()
    }
  }, [pdf, number, small])

  return <>
    {state === "loading" && <p role="status">Rendering page…</p>}
    {state === "failed" && (small ? <span>Open page</span> : <PreviewError retry={retry}/>)}
    <canvas ref={canvas} hidden={state !== "ready"} aria-label={label}/>
  </>
}

function PreviewError({retry}:{retry:()=>void}) {
  return <p role="alert">Couldn’t load the preview. <button type="button" onClick={retry}>Try again</button></p>
}

function Tool({label, icon:Icon, disabled, onClick}:{
  label:string, icon:LucideIcon, disabled:boolean, onClick:()=>void
}) {
  return <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
    <Icon aria-hidden="true" size={18}/>
  </button>
}

type Load = (original:boolean)=>Promise<ArrayBuffer>
function usePdf(load:Load,original:boolean,enabled=true) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)


  useEffect(() => {
    if (!enabled) return
    let disposed = false
    let task:ReturnType<typeof getDocument> | undefined
    async function open() {
      const bytes = await load(original)
      if (disposed) return
      task = getDocument({data:bytes, useWasm:false})
      const doc = await task.promise
      if (!disposed) {
        setPdf(doc)
      }
    }
    open().catch(() => { if (!disposed) setFailed(true) })
    return () => {
      disposed = true
      void task?.destroy()
    }
  }, [original, load, attempt, enabled])

  function retry() {
    setFailed(false)
    setPdf(undefined)
    setAttempt(n=>n+1)
  }
  return {pdf,failed,retry}
}

function Thumbnail({pdf,n,open,retry}:{pdf:PDFDocumentProxy,n:number,open:()=>void,retry:()=>void}) {
  const button = useRef<HTMLButtonElement>(null)
  const [visible,setVisible] = useState(false)
  useEffect(()=>{
    const observer = new IntersectionObserver(([entry])=>setVisible(!!entry?.isIntersecting),{rootMargin:"400px"})
    observer.observe(button.current!)
    return ()=>observer.disconnect()
  },[])
  return <button ref={button} aria-label={"Open page "+n} onClick={open}>
    <span>{visible && <Page small pdf={pdf} number={n} label={"Thumbnail "+n} retry={retry}/>}</span>{n}
  </button>
}

function Gallery({load,formatted,initial,close}:{
  load:Load,formatted:ReturnType<typeof usePdf>,initial:number,close:()=>void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [original,setOriginal] = useState(false)
  const [requested,request] = useState(false)
  const source = usePdf(load,true,requested)
  const {pdf,failed,retry} = original ? source : formatted
  const mode = original ? "Original" : "Formatted"
  const [selected,select] = useState(initial)
  const page = Math.min(selected,pdf?.numPages ?? selected)
  const [zoom,setZoom] = useState(100)
  const start = useRef<{x:number,y:number,left:number,top:number}|null>(null)
  const offset = useRef({left:0,top:0})
  useEffect(()=>{
    const node = dialog.current!
    node.showModal()
    return ()=>node.close()
  },[])
  function reset() {
    offset.current = {left:0,top:0}
    setZoom(100)
  }
  function move(delta:number) {
    if (!pdf || page+delta<1 || page+delta>pdf.numPages) return
    reset()
    select(page+delta)
  }
  return <dialog className="gallery" ref={dialog} aria-label="Document gallery" onClose={close}
    onKeyDown={e=>{
      if (e.key==="ArrowLeft") move(-1)
      if (e.key==="ArrowRight") move(1)
    }}>
    <div className="gallery-bar">
      <div role="group" aria-label="Compare versions">
        {["Original","Formatted"].map(name=><button key={name} aria-pressed={name===mode}
          onClick={()=>{if (name!==mode) {reset(); request(true); setOriginal(!original)}}}>{name}</button>)}
      </div>
      <Tool label="Close preview" icon={X} disabled={false} onClick={()=>dialog.current?.close()}/>
    </div>
    <div className="stage" key={mode+"-"+page+"-"+zoom} style={{cursor:zoom>100?"grab":"default"}}
      onPointerDown={e=>{
        if (e.target instanceof HTMLButtonElement) return
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = {x:e.clientX,y:e.clientY,...offset.current}
      }}
      onPointerMove={e=>{
        const drag = start.current
        const canvas = e.currentTarget.querySelector("canvas")
        if (!drag || zoom===100 || !canvas) return
        const bounds = canvas.getBoundingClientRect()
        const clamp = (v:number,max:number)=>Math.sign(v)*Math.min(Math.abs(v),Math.max(0,max/2))
        const left = clamp(drag.left+e.clientX-drag.x,bounds.width-e.currentTarget.clientWidth)
        const top = clamp(drag.top+e.clientY-drag.y,bounds.height-e.currentTarget.clientHeight)
        offset.current = {left,top}
        canvas.style.translate = left*100/zoom+"px "+top*100/zoom+"px"
      }}
      onPointerCancel={()=>{start.current=null}}
      onPointerUp={e=>{
        const drag = start.current
        start.current = null
        if (!drag || zoom!==100) return
        const dx = drag.x-e.clientX
        if (Math.abs(dx)>Math.max(45,Math.abs(drag.y-e.clientY))) move(Math.sign(dx))
      }}>
      {failed ? <PreviewError retry={retry}/> : pdf ?
        <div style={{transform:"scale("+zoom/100+")"}}>
          <Page pdf={pdf} number={page} label={mode+" page "+page} retry={retry}/>
        </div> : <p role="status">Loading preview…</p>}
    </div>
    <div className="gallery-bar">
      <div role="group" aria-label="Page navigation">
        <Tool label="Previous page" icon={ChevronLeft} disabled={!pdf || page<=1} onClick={()=>move(-1)}/>
        <span aria-live="polite">{pdf ? page+" / "+pdf.numPages : "…"}</span>
        <Tool label="Next page" icon={ChevronRight} disabled={!pdf || page>=pdf.numPages} onClick={()=>move(1)}/>
      </div>
      <div role="group" aria-label="Zoom">
        <Tool label="Zoom out" icon={Minus} disabled={zoom<=100} onClick={()=>{reset();setZoom(zoom-50)}}/>
        <span aria-live="polite">{zoom}%</span>
        <Tool label="Zoom in" icon={Plus} disabled={zoom>=300} onClick={()=>{reset();setZoom(zoom+50)}}/>
      </div>
    </div>
  </dialog>
}

export function Preview({load}:{load:Load}) {
  const formatted = usePdf(load,false)
  const {pdf,failed,retry} = formatted
  const [page,setPage] = useState<number>()
  const [expanded,setExpanded] = useState(false)
  const [mobile,setMobile] = useState(()=>matchMedia("(max-width:540px)").matches)
  useEffect(()=>{
    const media = matchMedia("(max-width:540px)")
    const update = ()=>setMobile(media.matches)
    media.addEventListener("change",update)
    return ()=>media.removeEventListener("change",update)
  },[])
  const limit = mobile ? 3 : 4
  return <section className="preview" aria-label="Document preview">
    <div className="preview-title"><h2>Preview</h2>
      {pdf && pdf.numPages>limit && <button className="quiet" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        {expanded?"Show fewer pages":"Show all "+pdf.numPages+" pages"}
      </button>}
    </div>
    {failed ? <PreviewError retry={retry}/> : pdf ?
      <div className="thumbnails">
        {Array.from({length:expanded?pdf.numPages:Math.min(pdf.numPages,limit)},(_,i)=>
          <Thumbnail key={i} pdf={pdf} n={i+1} open={()=>setPage(i+1)} retry={retry}/>)}
      </div> : <p role="status">Loading preview…</p>}
    <p>Fonts and page breaks may differ in Word. Check the PDF before submitting.</p>
    {page && <Gallery load={load} formatted={formatted} initial={page} close={()=>setPage(undefined)}/>}
  </section>
}
