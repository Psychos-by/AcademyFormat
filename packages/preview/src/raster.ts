import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { deflateSync } from "node:zlib"
import { createCanvas, type Canvas } from "@napi-rs/canvas"
import { concatTransformationMatrix, drawObject, PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"

const maxBytes = 64 * 1024 * 1024
const scale = 2.5
const label = "FormatMyWork.com"

function markedImage(canvas:Canvas) {
  const {width,height} = canvas
  const ctx = canvas.getContext("2d")
  const before = ctx.getImageData(0,0,width,height).data
  ctx.font = "bold 100px sans-serif"
  const size = Math.min(82*width/ctx.measureText(label).width,height/12)
  if (!Number.isFinite(size) || size<12) throw Error()
  ctx.font = "bold "+size+"px sans-serif"
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillStyle = "rgba(81,70,206,0.32)"
  for (const fraction of [0.2,0.5,0.8]) {
    ctx.setTransform(1,0,0,1,width/2,height*fraction)
    ctx.rotate(-Math.min(Math.PI/8,Math.atan(0.31*height/width)))
    ctx.fillText(label,0,0)
  }
  // Check real pixel changes in each band before encoding a single opaque RGB image.
  const after = ctx.getImageData(0,0,width,height).data
  const rgb = Buffer.allocUnsafe(width*height*3)
  const changed = [0,0,0]
  for (let p=0,j=0;p<after.length;p+=4) {
    if (after[p+3]!==255) throw Error()
    if (Math.abs(after[p]!-before[p]!)>20 || Math.abs(after[p+2]!-before[p+2]!)>20) {
      const band = Math.floor(3*p/after.length)
      changed[band]!++
    }
    rgb[j++] = after[p]!
    rgb[j++] = after[p+1]!
    rgb[j++] = after[p+2]!
  }
  if (changed.some(count=>count<width*height/1000)) throw Error()
  return deflateSync(rgb)
}

async function raster() {
  const data = Uint8Array.from(readFileSync(0))
  const task = getDocument({data,stopAtErrors:true,useWorkerFetch:false,useWasm:false,
    useSystemFonts:false,disableFontFace:true,verbosity:0,maxImageSize:32_000_000,
    standardFontDataUrl:fileURLToPath(new URL("./standard_fonts/",import.meta.resolve("pdfjs-dist/package.json")))})
  try {
    const source = await task.promise
    if (source.numPages<1 || source.numPages>500) throw Error()
    const result = await PDFDocument.create({updateMetadata:false})
    const images:Buffer[] = []
    let total = 0
    for (let n=1;n<=source.numPages;n++) {
      const page = await source.getPage(n)
      const {width,height} = page.getViewport({scale:1})
      const viewport = page.getViewport({scale})
      const w = Math.ceil(viewport.width), h = Math.ceil(viewport.height)
      if (!(w>=240 && h>=240 && w<=4500 && h<=4500 && w*h<=8_000_000)) throw Error()
      const canvas = createCanvas(w,h)
      await page.render({canvas:canvas as unknown as HTMLCanvasElement,viewport}).promise
      page.cleanup()
      const image = markedImage(canvas)
      canvas.width = canvas.height = 1
      images.push(image)
      total += image.length
      if (total>maxBytes) throw Error()
      // Only a new page and its marked pixel stream cross the document boundary.
      const target = result.addPage([width,height])
      const stream = result.context.stream(image,{Type:"XObject",Subtype:"Image",Filter:"FlateDecode",
        Width:w,Height:h,ColorSpace:"DeviceRGB",BitsPerComponent:8})
      const ref = target.node.newXObject("Page",result.context.register(stream))
      target.pushOperators(concatTransformationMatrix(width,0,0,height,0,0),drawObject(ref))
    }
    const bytes = await result.save()
    if (bytes.length>maxBytes) throw Error()
    const check = await PDFDocument.load(bytes,{updateMetadata:false})
    if (check.getPageCount()!==source.numPages) throw Error()
    for (const [i,page] of check.getPages().entries()) {
      const {width,height} = (await source.getPage(i+1)).getViewport({scale:1})
      if (page.getWidth()!==width || page.getHeight()!==height) throw Error()
      // Require exactly the lossless, verified image bytes for this page after serialization.
      const objects = page.node.Resources()!.lookup(PDFName.of("XObject"),PDFDict)
      if (objects.keys().length!==1) throw Error()
      const stream = objects.lookup(objects.keys()[0]!)
      if (!(stream instanceof PDFRawStream) || !images[i]!.equals(stream.contents)) throw Error()
    }
    return bytes
  } finally { await task.destroy() }
}

process.stdout.write(await raster())
