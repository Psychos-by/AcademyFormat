import { useEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, Minus, Plus, type LucideIcon } from "lucide-react"
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist"
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"
import "./preview.css"

GlobalWorkerOptions.workerSrc = workerUrl

function Page({pdf, number, label, retry}:{
  pdf:PDFDocumentProxy, number:number, label:string, retry:()=>void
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
      const viewport = page.getViewport({scale:Math.min(2000 / width, 3600 / height)})
      target.width = Math.ceil(viewport.width)
      target.height = Math.ceil(viewport.height)
      render = page.render({canvas:target, viewport})
      await render.promise
      if (disposed) return
      // Mark the displayed page only. The validated PDF stays byte-for-byte intact.
      const ctx = target.getContext("2d")!
      ctx.save()
      ctx.fillStyle = "rgba(81,70,206,0.12)"
      ctx.textAlign = "center"
      ctx.font = "600 " + Math.min(target.width / 19, target.height / 12) + "px sans-serif"
      for (const fraction of [0.2,0.5,0.8]) {
        ctx.setTransform(1,0,0,1,target.width / 2,target.height * fraction)
        ctx.rotate(-Math.PI / 8)
        ctx.fillText("Format My Work · Preview",0,0)
      }
      ctx.restore()
      setState("ready")
    }
    draw().catch(() => { if (!disposed) setState("failed") })
    return () => {
      disposed = true
      render?.cancel()
    }
  }, [pdf, number])

  return <>
    {state === "loading" && <p role="status">Rendering page…</p>}
    {state === "failed" && <PreviewError retry={retry}/>}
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

export function Preview({load}:{load:(original:boolean)=>Promise<ArrayBuffer>}) {
  const [original, setOriginal] = useState(false)
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(100)
  const mode = original ? "Original" : "Formatted"

  useEffect(() => {
    let disposed = false
    let task:ReturnType<typeof getDocument> | undefined
    async function open() {
      const bytes = await load(original)
      if (disposed) return
      task = getDocument({data:bytes, useWasm:false})
      const doc = await task.promise
      if (!disposed) {
        setPage(n => Math.min(n, doc.numPages))
        setPdf(doc)
      }
    }
    open().catch(() => { if (!disposed) setFailed(true) })
    return () => {
      disposed = true
      void task?.destroy()
    }
  }, [original, load, attempt])

  function show(next:boolean) {
    setFailed(false)
    setPdf(undefined)
    setOriginal(next)
    setAttempt(n => n + 1)
  }
  const retry = () => show(original)

  return <section className="preview" aria-label="Document preview">
    <div className="preview-controls">
      <div className="preview-switch" role="group" aria-label="Compare versions">
        {["Original", "Formatted"].map(name =>
          <button type="button" key={name} aria-pressed={name === mode}
            onClick={() => { if (name !== mode) show(!original) }}>{name}</button>)}
      </div>
      <div role="group" aria-label="Page navigation">
        <Tool label="Previous page" icon={ChevronLeft} disabled={!pdf || page <= 1} onClick={() => setPage(page-1)}/>
        <span aria-live="polite">{pdf ? `${page} / ${pdf.numPages}` : "… "}</span>
        <Tool label="Next page" icon={ChevronRight} disabled={!pdf || page >= pdf.numPages} onClick={() => setPage(page+1)}/>
      </div>
      <div role="group" aria-label="Zoom">
        <Tool label="Zoom out" icon={Minus} disabled={zoom <= 50} onClick={() => setZoom(zoom-25)}/>
        <span aria-live="polite">{zoom}%</span>
        <Tool label="Zoom in" icon={Plus} disabled={zoom >= 200} onClick={() => setZoom(zoom+25)}/>
      </div>
    </div>
    <div className="preview-scroll" key={mode+page} tabIndex={0} role="region" aria-label="Page view">
      {failed ? <PreviewError retry={retry}/> : pdf ?
        <div style={{width:zoom+"%", maxWidth:zoom*7.6, margin:"auto"}}>
          <Page pdf={pdf} number={page} label={`${mode} page ${page}`} retry={retry}/>
        </div> : <p role="status">Loading preview…</p>}
    </div>
  </section>
}
