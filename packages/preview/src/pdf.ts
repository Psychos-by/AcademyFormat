import { RenderError } from "./convert.ts"
import { verifyToc, type Entry, type Line } from "./toc.ts"

export async function inspectPdf(bytes: Uint8Array, entries?:readonly Entry[]) {
  try {
    if (Buffer.from(bytes.subarray(0,5)).toString() !== "%PDF-" ||
        !/%%EOF\s*$/.test(Buffer.from(bytes.subarray(-128)).toString())) throw Error()
    const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs")
    const task = getDocument({data:Uint8Array.from(bytes), stopAtErrors:true, fontExtraProperties:true,
      useWorkerFetch:false,useWasm:false,useSystemFonts:false,disableFontFace:true,verbosity:0})
    try {
      const pdf = await task.promise
      if (pdf.numPages < 1 || pdf.numPages > 500) throw Error()
      const fonts = new Set<string>()
      const marks = new Set<number>([OPS.showText,OPS.showSpacedText,OPS.paintImageXObject,
        OPS.paintInlineImageXObject,OPS.paintImageMaskXObject,OPS.constructPath,OPS.shadingFill])
      const sparsePages:number[] = []
      const lines:Line[] = []
      let painted = false
      for (let i=1;i<=pdf.numPages;i++) {
        const page = await pdf.getPage(i)
        const ops = await page.getOperatorList()
        if (ops.fnArray.some(code => marks.has(code))) painted = true
        for (const [j,code] of ops.fnArray.entries()) {
          if (code !== OPS.setFont) continue
          const font = page.commonObjs.get(ops.argsArray[j]![0])
          if (typeof font?.name === "string") fonts.add(font.name.replace(/^[A-Z]{6}\+/,""))
        }
        const interior = i>1 && i<pdf.numPages && !ops.fnArray.some(code=>code===OPS.paintImageXObject ||
            code===OPS.paintInlineImageXObject || code===OPS.paintImageMaskXObject)
        if (entries || interior) {
          const content = await page.getTextContent()
          if (entries) {
            let text = ""
            for (const item of content.items) {
              if (!("str" in item)) continue
              text += item.str
              if (item.hasEOL) {
                if (text.trim()) lines.push({text,page:i})
                text = ""
              }
            }
            if (text.trim()) lines.push({text,page:i})
          }
          if (interior && content.items.reduce((n,item)=>n+("str" in item ? item.str.trim().length : 0),0)<220)
            sparsePages.push(i)
        }
        page.cleanup()
      }
      if (!painted) throw Error()
      const headingPages = entries && await verifyToc(pdf,entries,lines)
      return {headingPages,pages:pdf.numPages, sparsePages, fonts:[...fonts].sort()}
    } finally { await task.destroy() }
  } catch { throw new RenderError("invalid PDF") }
}
