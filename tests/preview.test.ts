import { beforeEach, expect, test, vi } from "vitest"
import { PDFDocument, PDFName, PDFString } from "pdf-lib"
import { openManuscript } from "@academy/docx"
import { prepareRevision, publishRevision } from "@academy/preview"
import { convert, RenderError } from "../packages/preview/src/convert.ts"
import { inspectPdf } from "../packages/preview/src/pdf.ts"
import { fixture } from "./fixtures/docx.ts"

vi.mock("../packages/preview/src/convert.ts",async importOriginal => ({
  ...await importOriginal<typeof import("../packages/preview/src/convert.ts")>(), convert:vi.fn(),
}))
const mock = vi.mocked(convert)
const input = fixture("A")
const original = await openManuscript(input)
const store = {publish:vi.fn(async () => {})}

beforeEach(() => {
  mock.mockReset()
  store.publish.mockClear()
})

test("T08 candidate corruption blocks rendering and publication",async () => {
  await expect(publishRevision(store,"lease",original,fixture("C"))).rejects.toThrow()
  expect(mock).not.toHaveBeenCalled()
  expect(store.publish).not.toHaveBeenCalled()
})

test.each(["unavailable","timeout","conversion","cleanup"] as const)("T08 fail closed on %s",async code => {
  mock.mockRejectedValue(new RenderError(code))
  await expect(publishRevision(store,"lease",original,input)).rejects.toThrow(code)
  expect(store.publish).not.toHaveBeenCalled()
})

test.each(["","not a PDF","%PDF-1.6\nprivate diagnostic\n%%EOF"])("T08 invalid PDF %# never publishes",async data => {
  mock.mockResolvedValue(Buffer.from(data))
  await expect(publishRevision(store,"lease",original,input)).rejects.toThrow(/^Preview failed: invalid PDF$/)
  expect(store.publish).not.toHaveBeenCalled()
})

test("T08 blank and excessive PDF output cannot publish",async () => {
  const pdf = await PDFDocument.create()
  pdf.addPage()
  mock.mockResolvedValueOnce(Buffer.from(await pdf.save()))
  await expect(publishRevision(store,"lease",original,input)).rejects.toThrow("invalid PDF")
  for (let i=0;i<500;i++) pdf.addPage()
  mock.mockResolvedValueOnce(Buffer.from(await pdf.save()))
  await expect(publishRevision(store,"lease",original,input)).rejects.toThrow("invalid PDF")
  expect(store.publish).not.toHaveBeenCalled()
})

test("T08 one paired publication, no second publication on renderer failure", async () => {
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText("Synthetic")
  const bytes = Buffer.from(await pdf.save())
  mock.mockResolvedValueOnce(bytes).mockRejectedValueOnce(new RenderError("timeout"))
  const result = await publishRevision(store,"one",original,input)
  expect(result.pages).toBe(1)
  expect(result.documentHash).toBe(original.documentId)
  expect(mock.mock.calls[0]![0]).not.toBe(input)
  expect(mock.mock.calls[0]![0]).toEqual(input)
  expect(store.publish).toHaveBeenCalledWith("one",input,bytes,expect.objectContaining({
    watermarked:expect.any(Uint8Array),originalWatermarked:expect.any(Uint8Array),
    report:expect.objectContaining({previewHash:result.previewHash,watermarkedHash:expect.not.stringMatching(result.previewHash)}),
  }))
  await expect(publishRevision(store,"two",original,input)).rejects.toThrow("timeout")
  expect(store.publish).toHaveBeenCalledTimes(1)
})

test("conversion deadline must be finite and bounded",async () => {
  for (const timeout of [0,-1,Infinity,120001]) {
    await expect(prepareRevision(original,input,[],timeout)).rejects.toThrow("timeout")
  }
  expect(mock).not.toHaveBeenCalled()
})

test("warn about sparse interior pages while preserving the original page breaks",async()=>{
  const pdf = await PDFDocument.create()
  for (const value of ["Cover","Short","End"]) pdf.addPage().drawText(value)
  mock.mockResolvedValueOnce(Buffer.from(await pdf.save()))
  expect((await prepareRevision(original,input)).sparsePages).toEqual([2])
})

test("P19 T08 missing PDF heading destinations block delivery",async()=>{
  const {previewToc} = await import("./fixtures/previewToc.ts")
  const {manuscript,ops,output} = await previewToc()
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText("Streszczenie ... 1")
  mock.mockResolvedValueOnce(Buffer.from(await pdf.save()))
  await expect(publishRevision(store,"lease",manuscript,output,ops)).rejects.toThrow("invalid PDF")
  expect(store.publish).not.toHaveBeenCalled()
})

test("P19 T05 verify visible entries, bookmarks and heading text independently",async()=>{
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText("First\nchapter ........ 2",{x:50,y:500})
  const body = pdf.addPage()
  body.drawText("First chapter",{x:50,y:500})
  const bookmark = pdf.context.obj({Title:PDFString.of("First chapter"),Dest:[body.ref,"Fit"]})
  const ref = pdf.context.register(bookmark)
  pdf.catalog.set(PDFName.of("Outlines"),pdf.context.obj({First:ref,Last:ref,Count:1}))
  const bytes = await pdf.save()
  const entry = {text:"First chapter",page:2}
  expect((await inspectPdf(bytes,[entry])).headingPages).toEqual([2])
  await expect(inspectPdf(bytes,[{...entry,page:1}])).rejects.toThrow("invalid PDF")
  await expect(inspectPdf(bytes,[entry,entry])).rejects.toThrow("invalid PDF")
  bookmark.set(PDFName.of("Dest"),pdf.context.obj([pdf.getPage(0).ref,"Fit"]))
  await expect(inspectPdf(await pdf.save(),[entry])).rejects.toThrow("invalid PDF")
})
