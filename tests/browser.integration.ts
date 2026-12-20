import { AnalysisFailure } from "@academy/intelligence"
import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { createServer } from "vite"
import { inspect } from "./comparison.ts"
import { fixture } from "./fixtures/docx.ts"
import { brokenPdf, guidePdf, polishGuide, rtfGuide, rulesTable } from "./fixtures/guides.ts"
import { localServer } from "./fixtures/local.ts"
import { scriptedProvider } from "./fixtures/provider.ts"

const sha = (bytes:Uint8Array) => createHash("sha256").update(bytes).digest("hex")

// Independent check of actual browser downloads, including table formatting after Undo.
function verifyDocument(bytes:Uint8Array,size:number,minimal:boolean,italic=false) {
  const {doc} = inspect(bytes)
  const paragraphs = Array.from(doc.getElementsByTagName("w:p"))
  const run = (text:string) => paragraphs.find(p=>p.textContent===text)!.getElementsByTagName("w:r")[0]!
  assert.equal(run("Zażółć gęślą jaźń.Powierzchnia 2 m2").getElementsByTagName("w:sz")[0]?.getAttribute("w:val"),String(2*size))
  assert.notEqual(run("Analiza wyników.").getElementsByTagName("w:sz")[0]?.getAttribute("w:val"),"28")
  assert.equal(run("Tabela 1. Wyniki").getElementsByTagName("w:i").length,Number(italic))
  const grid = doc.getElementsByTagName("w:tblBorders")[0]!
  for (const edge of ["left","right","top","bottom","insideH","insideV"]) {
    assert.equal(grid.getElementsByTagName("w:"+edge)[0]!.getAttribute("w:val"),
      minimal && !["top","bottom"].includes(edge) ? "nil" : "single")
  }
  if (minimal) {
    const cells = doc.getElementsByTagName("w:tbl")[0]!.getElementsByTagName("w:tcBorders")
    assert.equal(cells.length,9)
    for (const cell of Array.from(cells).slice(0,3))
      assert.equal(cell.getElementsByTagName("w:bottom")[0]!.getAttribute("w:val"),"single")
  }
}

test("T09 browser journey with real previews, changes, Undo and current-only downloads", async t=>{
  let deny = false
  const provider = scriptedProvider()
  const usageKey = "synthetic-usage-key-for-browser-testing"
  const api = await localServer({
    model:"gpt-5-mini",version:"synthetic-meter",
    async analyze(request,meter) {
      await meter!.beforeRequest("gpt-5-mini",1000,8192)
      if (deny) throw new AnalysisFailure("billing")
      meter!.usage({input:100,cached:40,output:12})
      return provider.analyze(request)
    },
  },usageKey)
  t.after(()=>api.close())
  const web = await createServer({root:"apps/web",
    server:{host:"127.0.0.1",port:0,hmr:false,proxy:{"/api/":api.base}}})
  t.after(()=>web.close())
  await web.listen()
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({viewport:{width:1440,height:960}})
    const page = await context.newPage()
    const errors:string[] = []
    page.on("pageerror",error=>errors.push(error.message))
    const button = (name:string)=>page.getByRole("button",{name,exact:true})
    const count = (n:number)=>page.getByText("Corrections applied: "+n+"/10",{exact:true}).waitFor({timeout:60_000})
    const canvas = (label:string)=>page.locator('canvas[aria-label="'+label+'"]')
    const visible = (text:string)=>page.getByText(text).first().waitFor()
    async function screenshots(view:string) {
      await page.screenshot({path:"artifacts/browser/"+view+".png",fullPage:true})
      await page.setViewportSize({width:390,height:844})
      await page.screenshot({path:"artifacts/browser/"+view+"-mobile.png",fullPage:true})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      await page.setViewportSize({width:1440,height:960})
    }
    async function download(size:number,minimal:boolean,italic=false) {
      const [file,response] = await Promise.all([
        page.waitForEvent("download"),
        page.waitForResponse(r=>r.url().endsWith("/download")),
        button("Download DOCX").click(),
      ])
      assert.equal(file.suggestedFilename(),"Próba_formatMyWork.docx")
      const bytes = await readFile(await file.path())
      const digest = sha(bytes)
      const revision = await page.request.get(response.url().replace(/\/download$/,""),{
        headers:{authorization:(await response.request().headerValue("authorization"))!},
      })
      assert.equal((await revision.json()).report.documentHash,digest)
      verifyDocument(bytes,size,minimal,italic)
      return digest
    }
    async function change(text:string,n:number) {
      await page.getByLabel("Request changes").fill(text)
      await button("Apply changes").click()
      await page.locator(".processing").waitFor()
      await count(n)
      assert.equal(page.url(),bookmark)
    }
    async function undo(confirm:boolean) {
      const pending = page.waitForEvent("dialog")
      const click = button("Undo").click()
      const dialog = await pending
      const result = confirm ? page.waitForResponse(r=>r.url().endsWith("/undo")) : undefined
      if (confirm) await dialog.accept()
      else await dialog.dismiss()
      await click
      assert.equal(dialog.message(),"Undo the latest change? All changes from your last request will be lost. Your change count will stay the same.")
      if (result) {
        assert.equal((await result).status(),200)
        await button("Download DOCX").click({trial:true})
      }
    }

    await page.goto(web.resolvedUrls!.local[0]!)
    await button("Format document").waitFor()
    assert.equal(await page.title(),"Format My Work | Thesis and Paper Formatting for Word")
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"),"https://formatmywork.com/")
    await page.getByText("Format My Work",{exact:true}).waitFor()
    await page.locator(".brand img").evaluate((img:HTMLImageElement)=>img.decode())
    await screenshots("upload")
    const file = (name:string,bytes:Uint8Array)=>({name,mimeType:"application/octet-stream",buffer:Buffer.from(bytes)})
    await page.getByLabel("Manuscript").setInputFiles(file("Próba.docx",fixture("AB")))
    await page.getByLabel("Guidelines").setInputFiles([
      file("Tabela.docx",rulesTable()),file("Wytyczne.txt",polishGuide),
      file("Pages.pdf",await guidePdf("scan","font")),file("źródło14.txt",Buffer.from("Font 14")),
    ])
    await button("Format document").click()
    await page.waitForURL(/\?job=[a-f0-9-]{36}$/)
    const bookmark = page.url()
    const loader = page.locator(".processing")
    await loader.getByText("Próba.docx").waitFor()
    assert.deepEqual(await loader.boundingBox(),{x:0,y:0,width:1440,height:960})
    assert.equal(await page.locator("main[inert],header[inert]").count(),2)
    await count(0)
    await page.getByRole("heading",{name:"Próba.docx"}).waitFor()
    const other = await browser.newPage()
    await other.goto(bookmark)
    await other.getByRole("alert").filter({hasText:"another browser profile"}).waitFor()
    await other.close()
    await canvas("Formatted page 1").waitFor()
    await visible("Explicit guide")
    await visible("źródło14.txt")
    await visible("Tabela.docx")
    await visible("Pages.pdf · page 1 had no readable text.")
    await visible("14 pt")
    assert.ok(await button("Undo").isDisabled())
    const structure = provider.calls.structure
    assert.ok(structure>0)
    const expires = await page.locator("time").getAttribute("datetime")
    assert.ok(expires && Math.abs(Date.parse(expires)-Date.now()-14*86400000)<120000)
    const initial = await download(14,false)
    await button("Next page").click()
    const formatted = canvas("Formatted page 2")
    await formatted.waitFor()
    await screenshots("result")
    const pixels = sha(await formatted.screenshot())
    await button("Original").click()
    const [pdf,response] = await Promise.all([
      page.waitForEvent("download"),
      page.waitForResponse(r=>r.url().endsWith("/preview")),
      button("Download PDF").click(),
    ])
    assert.equal(pdf.suggestedFilename(),"Próba_formatMyWork.pdf")
    assert.equal(sha(await readFile(await pdf.path())),sha(await response.body()))
    const original = canvas("Original page 2")
    assert.notEqual(sha(await original.screenshot()),pixels)
    const width = (await original.boundingBox())!.width
    await button("Zoom in").click()
    await page.waitForFunction(w=>document.querySelector("canvas")!.getBoundingClientRect().width>w,width)
    await button("Zoom out").click()
    await button("Previous page").click()
    await canvas("Original page 1").waitFor()
    await button("Formatted").click()
    await canvas("Formatted page 1").waitFor()

    await change("12 pt body text and minimal table borders",1)
    await visible("Minimal")
    const first = await download(12,true)
    await change("14 pt body text",2)
    const second = await download(14,true)
    assert.equal(new Set([initial,first,second]).size,3)
    await undo(false)
    assert.equal(await download(14,true),second)
    await undo(true)
    await page.reload()
    await count(2)
    const reopened = await context.newPage()
    await reopened.goto(bookmark)
    await reopened.getByRole("heading",{name:"Próba.docx"}).waitFor()
    await reopened.getByText("Corrections applied: 2/10").waitFor()
    await reopened.close()
    await visible("12 pt")
    await visible("Minimal")
    assert.equal(await download(12,true),first)
    await change("Italic captions",3)
    assert.notEqual(await download(12,true,true),first)
    await undo(true)
    await undo(true)
    await count(3)
    assert.equal(await download(14,false),initial)
    assert.ok(await button("Undo").isDisabled())
    assert.equal(await page.getByText(/\b(redo|history)\b/i).count(),0)
    assert.deepEqual(provider.calls,{structure,requirements:4})
    assert.equal(provider.resolutionCalls,1)
    await page.getByLabel("Request changes").fill("Rewrite the document")
    await button("Apply changes").click()
    await visible("No applicable changes")
    await count(3)
    assert.equal(await download(14,false),initial)
    const admin = await context.newPage()
    await admin.goto(new URL("/usage",bookmark).href)
    await admin.getByLabel("Access key").fill(usageKey)
    await admin.getByLabel("Job ID").fill(new URL(bookmark).searchParams.get("job")!)
    const lookup = admin.getByRole("button",{name:"View usage"})
    await lookup.click()
    await admin.locator("details").getByText("Resolve conflict",{exact:true}).waitFor()
    const conflict = admin.locator(".panel.scroll tr").filter({hasText:"Resolve conflict"})
    assert.equal(await conflict.locator("td").last().innerText(),"$0.00004")
    assert.equal(await admin.locator("details[open] .success").count(),structure+2+6)
    assert.equal(await admin.locator("details").count(),5)
    assert.equal(await admin.locator("details[open]").count(),1)
    await admin.locator("summary").nth(1).click()
    await admin.getByText("Reused",{exact:true}).first().waitFor()
    assert.ok(!(await admin.locator("body").innerText()).includes("Próba"))
    assert.ok(!admin.url().includes(usageKey))
    await admin.setViewportSize({width:390,height:844})
    assert.ok(await admin.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await change("apa7",4)
    await visible("APA 7 · v5")
    await page.getByText("Document structure",{exact:true}).click()
    await visible("Ordinary paragraphs by section")
    await download(14,true)
    page.once("dialog",dialog=>dialog.accept())
    await button("Delete session").click()
    await page.waitForURL(web.resolvedUrls!.local[0]!)
    await lookup.click()
    await admin.getByRole("alert").waitFor()
    await admin.getByLabel("Job ID").fill("")
    await lookup.click()
    await admin.getByText("Daily usage",{exact:false}).waitFor()
    assert.equal(await admin.locator("details").count(),0)
    await admin.close()
    const deleted = await context.newPage()
    await deleted.goto(bookmark)
    await deleted.getByRole("alert").filter({hasText:"expired"}).waitFor()
    await deleted.close()
    await button("Format document").waitFor()
    await page.getByLabel("Manuscript").setInputFiles(file("Próba.docx",fixture("AB")))
    const invalid = [
      file("Scan.pdf",await guidePdf("scan")),file("Corrupt.pdf",brokenPdf),
      file("Empty.txt",new Uint8Array()),file("Unsupported.rtf",rtfGuide),
    ]
    await page.getByLabel("Guidelines").setInputFiles(invalid)
    await button("Format document").click()
    for (const guide of invalid) await page.getByRole("alert").filter({hasText:guide.name}).first().waitFor()
    deny = true
    await page.reload()
    await page.getByLabel("Manuscript").setInputFiles(file("Retry.docx",fixture("AB")))
    await page.getByLabel("Instructions",{exact:true}).fill("12 pt body")
    await button("Format document").click()
    await visible("Check the project’s billing")
    await visible("retry without uploading again")
    assert.equal(await page.getByText("Delete this session to start over").count(),0)
    const retryUrl = page.url()
    deny = false
    await button("Retry").click()
    await count(0)
    assert.equal(page.url(),retryUrl)
    page.once("dialog",dialog=>dialog.accept())
    await button("Delete session").click()
    await button("Format document").waitFor()
    const standard = page.getByLabel("Formatting standard")
    assert.equal(await standard.inputValue(),"")
    await page.getByLabel("Manuscript").setInputFiles(file("Próba.docx",fixture("AB")))
    assert.ok(await button("Format document").isDisabled())
    await standard.selectOption("apa7")
    assert.ok(await button("Format document").isEnabled())
    await standard.selectOption("")
    assert.ok(await button("Format document").isDisabled())
    await standard.selectOption("apa7-pl")
    await button("Format document").click()
    await count(0)
    await visible("Polish APA 7 · v5")
    await page.getByText("Manual checks for this standard").click()
    await visible("Polish adaptation")
    await screenshots("standard")
    await download(12,true)
    await page.getByLabel("Request changes").fill("14 pt body")
    await button("Apply changes").click()
    await count(1)
    await visible("Polish APA 7 · v5")
    await download(14,true)
    assert.deepEqual(errors,[])
  } finally {
    await browser.close()
  }
})
