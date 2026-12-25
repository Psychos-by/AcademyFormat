import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"
import { strFromU8, unzipSync } from "fflate"
import { prepareRevision } from "@academy/preview"
import { previewToc } from "./fixtures/previewToc.ts"
import { inspectPdf } from "../packages/preview/src/pdf.ts"

test("P19 Writer edits a heading and regenerates the index before saving DOCX",async t=>{
  const dir = await mkdtemp("/private/tmp/academy-toc-")
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const {manuscript,ops,output} = await previewToc()
  const {document,preview} = await prepareRevision(manuscript,output,ops)
  const entries = ["Streszczenie","Wstęp","1. Metoda","1.1. Dane","Bibliografia"].map((text,i)=>({text,page:i ? 3 : 2}))
  const initial = await inspectPdf(preview,entries)
  assert.equal(initial.pages,3)
  assert.deepEqual(initial.headingPages,[2,3,3,3,3])
  await writeFile(join(dir,"source.docx"),document)
  const url = pathToFileURL(dir).href
  function writer(...args:string[]) {
    execFileSync("/Applications/LibreOffice.app/Contents/MacOS/soffice",[
      "-env:UserInstallation="+url+"/profile","--headless","--norestore",...args,
    ],{cwd:dir,timeout:45000,env:{TMPDIR:dir+"/",HOME:dir,LANG:"en_US.UTF-8",PATH:"/usr/bin:/bin"}})
  }
  writer("--convert-to","fodt","source.docx")
  const opened = await readFile(join(dir,"source.fodt"),"utf8")
  assert.equal(opened.match(/<text:table-of-content /g)?.length,1)
  assert.match(opened,/<text:table-of-content-source text:outline-level="3"/)
  // Run only in this test's disposable application profile on its own synthetic input.
  const module = join(dir,"profile/user/basic/Standard/Module1.xba")
  const template = await readFile(module,"utf8")
  await writeFile(module,template.replace("</script:module>",`
Sub RefreshSynthetic
  Dim doc As Object, cursor As Object
  doc = StarDesktop.loadComponentFromURL("${url}/source.docx", "_blank", 0, Array())
  cursor = doc.Text.createTextCursor()
  cursor.gotoEnd(False)
  cursor.gotoPreviousParagraph(False)
  cursor.gotoEndOfParagraph(True)
  cursor.String = "Literatura"
  cursor.BreakType = com.sun.star.style.BreakType.PAGE_BEFORE
  doc.DocumentIndexes.getByIndex(0).update()
  Dim args(0) As New com.sun.star.beans.PropertyValue
  args(0).Name = "FilterName"
  args(0).Value = "Office Open XML Text"
  doc.storeAsURL("${url}/edited.docx", args())
  doc.close(True)
End Sub
</script:module>`))
  writer("macro:///Standard.Module1.RefreshSynthetic()")
  const edited = await readFile(join(dir,"edited.docx"))
  const xml = strFromU8(unzipSync(edited)["word/document.xml"]!)
  assert.equal(xml.match(/\bTOC\b/g)?.length,1)
  assert.equal(xml.replace(/<[^>]+>/g,"").match(/Literatura/g)?.length,2)
  assert.doesNotMatch(xml,/Bibliografia/)
  writer("--convert-to","pdf","edited.docx")
  entries[4] = {text:"Literatura",page:4}
  const result = await inspectPdf(await readFile(join(dir,"edited.pdf")),entries)
  assert.equal(result.pages,4)
  assert.deepEqual(result.headingPages,[2,3,3,3,4])
})
