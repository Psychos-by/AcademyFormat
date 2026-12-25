import { inflateSync } from "node:zlib"
import { expect, test } from "vitest"
import { degrees, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, rgb } from "pdf-lib"
import { watermarkPreview } from "@academy/preview"

test("T14 each page contains one marked raster with legible ink and the original displayed geometry",async()=>{
  const source = await PDFDocument.create()
  const sizes = [[420,600],[600,420],[430,610]] as const
  for (const [width,height] of sizes) {
    const page = source.addPage([width,height])
    page.drawText("Private table 123.45",{x:40,y:height-50,size:10})
    page.drawRectangle({x:30,y:height-60,width:180,height:30,borderWidth:0.5,borderColor:rgb(0,0,0)})
  }
  source.getPage(2).setRotation(degrees(90))
  const clean = await source.save()
  const marked = await watermarkPreview(clean)
  expect(Buffer.from(marked).includes(Buffer.from(clean))).toBe(false)
  const output = await PDFDocument.load(marked)
  expect(output.getPageCount()).toBe(3)
  for (const [i,page] of output.getPages().entries()) {
    const [width,height] = i===2 ? [610,430] : sizes[i]!
    expect(page.getSize()).toEqual({width,height})
    const objects = page.node.Resources()!.lookup(PDFName.of("XObject"),PDFDict)
    expect(objects.keys()).toHaveLength(1)
    const image = objects.lookup(objects.keys()[0]!)
    if (!(image instanceof PDFRawStream)) throw Error("Missing image stream")
    expect(image.dict.lookup(PDFName.of("Subtype"))).toEqual(PDFName.of("Image"))
    const w = image.dict.lookup(PDFName.of("Width"),PDFNumber).asNumber()
    const h = image.dict.lookup(PDFName.of("Height"),PDFNumber).asNumber()
    expect(w).toBe(width*2.5)
    expect(h).toBe(height*2.5)
    const pixels = inflateSync(image.contents)
    expect(pixels.length).toBe(w*h*3)
    const purple = [0,0,0]
    let text = 0, border = 0
    for (let p=0;p<pixels.length;p+=3) {
      if (pixels[p+2]!-pixels[p]!>25) purple[Math.floor(3*p/pixels.length)]!++
      if (i===2 || pixels[p+2]!>120) continue
      const x = (p/3%w)/2.5, y = Math.floor(p/3/w)/2.5
      if (x>=40 && x<180 && y>35 && y<55) text++
      if (x>=31 && x<209 && Math.abs(y-60)<1) border++
    }
    for (const count of purple) expect(count).toBeGreaterThan(w*h/1000)
    if (i!==2) {
      expect(text).toBeGreaterThan(300)
      expect(border).toBeGreaterThan(400)
    }
  }
})

test("T14 broken input and excessive raster dimensions return no preview",async()=>{
  await expect(watermarkPreview(Buffer.from("malformed"))).rejects.toThrow("Preview failed")
  const source = await PDFDocument.create()
  source.addPage([5000,5000]).drawText("Too large")
  await expect(watermarkPreview(await source.save())).rejects.toThrow("Preview failed")
})
