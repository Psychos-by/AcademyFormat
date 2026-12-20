import { RenderError } from "./convert.ts"

export async function inspectPdf(bytes: Uint8Array) {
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
        if (i>1 && i<pdf.numPages && !ops.fnArray.some(code=>code===OPS.paintImageXObject ||
            code===OPS.paintInlineImageXObject || code===OPS.paintImageMaskXObject)) {
          const content = await page.getTextContent()
          if (content.items.reduce((n,item)=>n+("str" in item ? item.str.trim().length : 0),0)<220)
            sparsePages.push(i)
        }
        page.cleanup()
      }
      if (!painted) throw Error()
      return {pages:pdf.numPages, sparsePages, fonts:[...fonts].sort()}
    } finally { await task.destroy() }
  } catch { throw new RenderError("invalid PDF") }
}
