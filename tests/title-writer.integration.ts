import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"
import { inspectPdf } from "../packages/preview/src/pdf.ts"

// Use only the synthetic pairs produced by the P18 browser journey.
const source = resolve("artifacts/browser/title")
const cases = [
  "missing-Wstęp-initial","missing-Wstęp-adjusted","missing-Wstęp-undo",
  "missing-Streszczenie-initial","missing-Spis treści-initial","missing-prose-initial",
  "manual-Wstęp-initial","before-Wstęp-initial","section-Wstęp-initial",
  "ambiguous-Wstęp-initial","single-prose-initial",
]

async function pages(file:string) {
  const bytes = await readFile(file)
  const {fonts} = await inspectPdf(bytes)
  const task = getDocument({data:Uint8Array.from(bytes),verbosity:0})
  try {
    const pdf = await task.promise
    const text:string[] = []
    for (let i=1;i<=pdf.numPages;i++) {
      const page = await pdf.getPage(i)
      const content = await page.getTextContent()
      text.push(content.items.map(item=>"str" in item ? item.str : "").join("").replace(/\s/g,""))
    }
    return {text,fonts}
  } finally { await task.destroy() }
}

test("P18 Writer opens, saves and reopens the browser downloads with edited text",async t=>{
  const dir = await mkdtemp("/private/tmp/academy-writer-")
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const profile = pathToFileURL(join(dir,"profile")).href
  // Use the same local font directories as the isolated preview renderer.
  const config = join(dir,"fonts.conf")
  await writeFile(config,`<fontconfig>
    <dir>/System/Library/Fonts</dir>
    <dir>/Library/Fonts</dir>
    <dir>/Applications/LibreOffice.app/Contents/Resources/fonts/truetype</dir>
    <cachedir>${dir}/font-cache</cachedir>
  </fontconfig>`)
  async function convert(from:string,ext:string,to:string,format:string) {
    await mkdir(to,{recursive:true})
    execFileSync("/Applications/LibreOffice.app/Contents/MacOS/soffice",[
      "-env:UserInstallation="+profile,"--headless","--norestore","--convert-to",format,"--outdir",to,
      ...cases.map(name=>join(from,name+"."+ext)),
    ],{timeout:90_000,env:{FONTCONFIG_FILE:config,HOME:dir,TMPDIR:dir+"/",PATH:"/usr/bin:/bin",LANG:"en_US.UTF-8"}})
  }

  const opened = join(dir,"opened")
  const editable = join(dir,"editable")
  const saved = join(dir,"saved")
  await convert(source,"docx",opened,"pdf:writer_pdf_Export")
  await convert(source,"docx",editable,"fodt")
  for (const name of cases) {
    const file = join(editable,name+".fodt")
    const xml = await readFile(file,"utf8")
    assert.ok(xml.includes("Zażółć"),name)
    const edited = xml.replace("Zażółć","Test Zażółć").replace("Streszczenie","Streszczenie testowe")
    await writeFile(file,edited)
  }
  await convert(editable,"fodt",saved,"docx:Office Open XML Text")
  await convert(saved,"docx",saved,"pdf:writer_pdf_Export")
  for (const name of cases) {
    const expected = await pages(join(source,name+".pdf"))
    const initial = await pages(join(opened,name+".pdf"))
    const reopened = await pages(join(saved,name+".pdf"))
    assert.deepEqual(initial,expected,name)
    assert.deepEqual(reopened.fonts,initial.fonts,name)
    assert.equal(initial.text.length,/^(single|ambiguous)-/.test(name) ? 1 : 2,name)
    const edited = expected.text.map(s=>s.replace("Zażółć","TestZażółć").replace("Streszczenie","Streszczenietestowe"))
    assert.ok(edited.at(-1)?.includes("TestZażółć"),name)
    if (name.includes("Streszczenie")) assert.ok(edited[1]?.includes("Streszczenietestowe"))
    assert.deepEqual(reopened.text,edited,name)
    console.log(name,initial.text.length,"pages",initial.fonts.join(", "), "reopened",reopened.fonts.join(", "))
  }
})
