import { AnalysisFailure } from "@academy/intelligence"
import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { chromium, type Page, type Response } from "playwright"
import { createServer } from "vite"
import { inspect } from "./comparison.ts"
import { fixture } from "./fixtures/docx.ts"
import { titleFixture } from "./fixtures/title.ts"
import { brokenPdf, guidePdf, polishGuide, rtfGuide, rulesTable } from "./fixtures/guides.ts"
import { localServer } from "./fixtures/local.ts"
import { unlock } from "./fixtures/payment.ts"
import { scriptedProvider } from "./fixtures/provider.ts"

const sha = (bytes:Uint8Array) => createHash("sha256").update(bytes).digest("hex")

// Only the test process can reach the mock payment provider.
async function unlockBookmark(page:Page,api:Awaited<ReturnType<typeof localServer>>) {
  const id = new URL(page.url()).searchParams.get("job")!
  const cookie = (await page.context().cookies()).find(entry=>entry.name==="resume_"+id)
  assert.ok(cookie?.httpOnly)
  const {report} = await api.store.revision(cookie.value,id)
  await unlock(api.store,cookie.value)
  await page.reload()
  await page.getByText("Both files are watermark-free.").waitFor()
  return report
}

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
  },usageKey,"mock")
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
    const count = (n:number)=>page.getByText("Follow-up requests used: "+n+"/10",{exact:true}).waitFor({timeout:60_000})
    const canvas = (label:string)=>page.locator('canvas[aria-label="'+label+'"]')
    const visible = (text:string)=>page.getByText(text).first().waitFor()
    async function screenshots(view:string) {
      await page.evaluate(()=>window.scrollTo(0,0))
      const checkGap = async ()=>{
        if (view!=="upload") assert.ok(await page.locator(".checks").evaluate(e=>
          e.nextElementSibling!.getBoundingClientRect().top-e.getBoundingClientRect().bottom>=20))
      }
      await checkGap()
      await page.screenshot({path:"artifacts/browser/"+view+".png",fullPage:true})
      await page.setViewportSize({width:390,height:844})
      await checkGap()
      await page.screenshot({path:"artifacts/browser/"+view+"-mobile.png",fullPage:true})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      await page.setViewportSize({width:1440,height:960})
    }
    async function download(version:number,size:number,minimal:boolean,italic=false) {
      const [file,response] = await Promise.all([
        page.waitForEvent("download"),
        page.waitForResponse(r=>r.url().endsWith("/download")),
        button("Download DOCX").click(),
      ])
      assert.equal(file.suggestedFilename(),"Próba_formatMyWork_rev"+version+".docx")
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

    const assets:Response[] = []
    function track(response:Response) {
      if (/\/api\/revisions\/[^/]+\/(?:preview|original-preview|download|download-pdf)$/.test(response.url()))
        assets.push(response)
    }
    page.on("response",track)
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
    await page.getByText("Próba.docx").waitFor()
    const other = await browser.newPage()
    await other.goto(bookmark)
    await other.getByRole("alert").filter({hasText:"another browser profile"}).waitFor()
    await other.close()
    await canvas("Thumbnail 1").waitFor()
    const total = async ()=> (await page.locator(".stats h2").innerText()).replace(/\s+/g," ")
    const toggleSettings = ()=>page.locator(".checks summary").click()
    assert.equal(await total(),"1 item formatted")
    assert.equal(await page.getByText(/Check the title page in Word/).count(),1)
    const paragraphs = page.locator(".improvement summary").filter({hasText:"paragraph"})
    assert.equal(await page.locator(".improvement[open]").count(),0)
    await paragraphs.focus()
    await page.keyboard.press("Enter")
    assert.match(await page.locator(".improvements").innerText(),/11 pt/)
    assert.match(await page.locator(".improvements").innerText(),/14 pt/)
    await paragraphs.click()
    await page.locator(".checks summary").focus()
    await page.keyboard.press("Enter")
    await visible("źródło14.txt")
    await visible("Pages.pdf · page 1 had no readable text.")
    await toggleSettings()
    await screenshots("result")
    await button("Open page 1").click()
    await canvas("Formatted page 1").waitFor()
    await page.keyboard.press("Escape")
    assert.ok(await button("Open page 1").evaluate(e=>e===document.activeElement))
    assert.ok(await button("Undo").isDisabled())
    const structure = provider.calls.structure
    assert.ok(structure>0)
    const expires = await page.locator("time").getAttribute("datetime")
    assert.ok(expires && Math.abs(Date.parse(expires)-Date.now()-14*86400000)<120000)
    await visible("One payment unlocks watermark-free downloads")
    for (const name of ["Download DOCX","Download PDF","Apply changes","Undo"])
      assert.ok(await button(name).isDisabled())
    assert.ok(await page.getByLabel("Request changes").isDisabled())
    assert.ok(await button("Delete session").isEnabled())
    await button("Open page 1").click()
    await button("Next page").click()
    const formatted = canvas("Formatted page 2")
    await formatted.waitFor()
    await page.screenshot({path:"artifacts/browser/watermark.png"})
    const pixels = sha(await formatted.screenshot())
    await button("Original").click()
    const original = canvas("Original page 2")
    assert.notEqual(sha(await original.screenshot()),pixels)
    assert.equal(await total(),"1 item formatted")
    const width = (await original.boundingBox())!.width
    await button("Zoom in").click()
    await page.waitForFunction(w=>document.querySelector("dialog canvas")!.getBoundingClientRect().width>w,width)
    await page.screenshot({path:"artifacts/browser/original-table-zoom.png"})
    await button("Zoom out").click()
    await button("Previous page").click()
    await canvas("Original page 1").waitFor()
    await button("Formatted").click()
    await canvas("Formatted page 1").waitFor()

    await button("Close preview").click()
    page.off("response",track)
    assert.deepEqual(assets.map(r=>r.url().split("/").at(-1)),["preview","original-preview"])
    const hashes = await Promise.all(assets.map(async r=>{
      assert.equal(r.headers()["cache-control"],"private, no-store")
      return sha(await r.body())
    }))
    const report = await unlockBookmark(page,api)
    assert.deepEqual(hashes,[report.watermarkedHash,report.originalWatermarkedHash])
    for (const hash of hashes) {
      assert.notEqual(hash,report.previewHash)
      assert.notEqual(hash,report.originalPreviewHash)
    }
    await count(0)
    const initial = await download(1,14,false)
    const [pdf,response] = await Promise.all([
      page.waitForEvent("download"),
      page.waitForResponse(r=>r.url().endsWith("/download-pdf")),
      button("Download PDF").click(),
    ])
    assert.equal(pdf.suggestedFilename(),"Próba_formatMyWork_rev1.pdf")
    assert.equal(sha(await readFile(await pdf.path())),report.previewHash)
    assert.equal(sha(await response.body()),report.previewHash)
    await change("12 pt body text and minimal table borders",1)
    assert.equal(await total(),"3 items formatted")
    assert.match(await page.locator(".improvements").innerText(),/2 tables/)
    await toggleSettings()
    await page.locator(".checks").getByText(/Minimal/).first().waitFor()
    await button("Open page 2").click()
    await canvas("Formatted page 2").waitFor()
    await button("Zoom in").click()
    await canvas("Formatted page 2").waitFor()
    await page.screenshot({path:"artifacts/browser/minimal-table-zoom.png"})
    await button("Close preview").click()
    const first = await download(2,12,true)
    await change("14 pt body text",2)
    const second = await download(3,14,true)
    const [thirdPdf] = await Promise.all([page.waitForEvent("download"),button("Download PDF").click()])
    assert.equal(thirdPdf.suggestedFilename(),"Próba_formatMyWork_rev3.pdf")
    assert.equal(new Set([initial,first,second]).size,3)
    await undo(false)
    assert.equal(await download(3,14,true),second)
    await undo(true)
    await page.reload()
    await count(2)
    const reopened = await context.newPage()
    await reopened.goto(bookmark)
    await reopened.getByText("Próba.docx").waitFor()
    await reopened.getByText("Follow-up requests used: 2/10").waitFor()
    // Older reports, a no-op, and an incomplete comparison must not share the same headline.
    for (const [comparison,title] of [
      [undefined,"No change report for this version"],[{items:[],unverified:0},"No formatting changes"],
      [{items:[],unverified:2},"We couldn’t confirm any changes"],
    ] as const) {
      await reopened.route("**/api/revisions/*",async route=>{
        const response = await route.fetch()
        const json = await response.json()
        json.report.comparison = comparison
        await route.fulfill({response,json})
      },{times:1})
      await reopened.reload()
      await reopened.getByRole("heading",{name:title,exact:true}).waitFor()
    }
    await reopened.route("**/api/revisions/*",async route=>{
      const response = await route.fetch()
      const json = await response.json()
      const report = json.report
      const statuses = ["inapplicable","unchanged","unverified","changed","unconfirmedOutput"]
      report.rules = statuses.map((_,i)=>({...report.rules[0],ruleId:"check"+i,feature:"fontSizePt",value:10+i}))
      report.comparison.checks = statuses.map((status,i)=>({status,ruleId:"check"+i}))
      await route.fulfill({response,json})
    },{times:1})
    await reopened.reload()
    await reopened.getByRole("button",{name:"See what to check in Word"}).click()
    assert.ok(await reopened.locator("#review-rules").evaluate(e=>e===document.activeElement))
    assert.deepEqual(await reopened.locator(".checks h3").allTextContents(),
      ["Needs review · 1","Fixed · 1","No change needed · 2","Not relevant · 1"])
    assert.match(await reopened.locator("#review-rules").innerText(),/14 pt/)
    assert.equal(await reopened.locator(".rule .fixed").count(),1)
    assert.match(await reopened.locator(".rule").filter({hasText:"13 pt"}).innerText(),/Fixed/)
    await reopened.close()
    await paragraphs.click()
    assert.match(await page.locator(".improvements").innerText(),/12 pt/)
    assert.equal(await total(),"3 items formatted")
    assert.match(await page.locator(".improvements").innerText(),/2 tables/)
    await toggleSettings()
    await page.locator(".checks").getByText(/Minimal/).first().waitFor()
    assert.equal(await download(2,12,true),first)
    await change("Italic captions",3)
    assert.notEqual(await download(4,12,true,true),first)
    await undo(true)
    await undo(true)
    await count(3)
    assert.equal(await download(1,14,false),initial)
    assert.ok(await button("Undo").isDisabled())
    assert.equal(await page.getByText(/\b(redo|history)\b/i).count(),0)
    assert.deepEqual(provider.calls,{structure,requirements:4})
    assert.equal(provider.resolutionCalls,1)
    await page.getByLabel("Request changes").fill("Rewrite the document")
    await button("Apply changes").click()
    await visible("No applicable changes")
    assert.equal(await total(),"1 item formatted")
    await count(3)
    assert.equal(await download(1,14,false),initial)
    const admin = await context.newPage()
    await admin.goto(new URL("/usage",bookmark).href)
    await admin.getByLabel("Access key").fill(usageKey)
    await admin.getByLabel("Job ID").fill(new URL(bookmark).searchParams.get("job")!)
    const lookup = admin.getByRole("button",{name:"View usage"})
    await lookup.click()
    await admin.locator("details").getByText("Resolve conflict",{exact:true}).waitFor()
    const conflict = admin.locator(".panel.scroll tr").filter({hasText:"Resolve conflict"})
    assert.equal(await conflict.locator("td").last().innerText(),"$0.00004")
    assert.equal(await admin.locator("details[open] .success").count(),structure+2+7)
    assert.equal(await admin.locator("details").count(),5)
    assert.equal(await admin.locator("details[open]").count(),1)
    await admin.locator("summary").nth(1).click()
    await admin.getByText("Reused",{exact:true}).first().waitFor()
    assert.ok(!(await admin.locator("body").innerText()).includes("Próba"))
    assert.ok(!admin.url().includes(usageKey))
    await admin.setViewportSize({width:390,height:844})
    assert.ok(await admin.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await change("apa7",4)
    await toggleSettings()
    await visible("Selected standard")
    assert.equal(await page.getByText(/Manual checks for this standard|Document structure|APA 7 · v/).count(),0)
    await download(5,14,true)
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
    await canvas("Thumbnail 1").waitFor()
    await screenshots("standard")
    await page.setViewportSize({width:390,height:844})
    assert.equal(await page.locator(".thumbnails button").count(),3)
    await button("Show all 5 pages").click()
    await canvas("Thumbnail 5").waitFor()
    await button("Show fewer pages").click()
    await button("Open page 2").click()
    await canvas("Formatted page 2").waitFor()
    const stage = page.locator(".stage")
    await stage.dragTo(stage,{sourcePosition:{x:260,y:210},targetPosition:{x:70,y:210}})
    await canvas("Formatted page 3").waitFor()
    await page.keyboard.press("ArrowLeft")
    await canvas("Formatted page 2").waitFor()
    await page.keyboard.press("ArrowLeft")
    await canvas("Formatted page 1").waitFor()
    await page.keyboard.press("Escape")
    await toggleSettings()
    await visible("Selected standard")
    await visible("No change needed")
    assert.equal(await page.getByText(/Original formatting unknown/).count(),0)
    const fixedRows = page.locator(".checks section").filter({has:page.getByRole("heading",{name:/^Fixed ·/})}).locator(".rule")
    assert.ok(await fixedRows.count()>0)
    assert.equal(await fixedRows.locator(".fixed svg").count(),await fixedRows.count())
    assert.ok(await fixedRows.evaluateAll(rows=>rows.every(row=>{
      const badge = row.querySelector(".fixed")!
      return getComputedStyle(badge).color==="rgb(19, 112, 82)" &&
        Math.abs(badge.getBoundingClientRect().right-row.getBoundingClientRect().right)<1
    })))
    await page.locator(".rule").last().scrollIntoViewIfNeeded()
    assert.ok(await button("Download DOCX").evaluate(b=>b.getBoundingClientRect().top>=0 && b.getBoundingClientRect().bottom<=innerHeight))
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    assert.equal(await page.locator(".results *").evaluateAll(nodes=>nodes.filter(n=>
      n.scrollHeight>n.clientHeight && ["auto","scroll"].includes(getComputedStyle(n).overflowY)).length),0)
    assert.equal(await page.locator(".checks").count(),1)
    assert.equal(await page.locator(".improvement[open]").count(),0)
    await paragraphs.click()
    assert.equal(await page.locator(".improvement[open]").count(),1)
    assert.equal(await page.locator(".improvement[open] .fixed").count(),await page.locator(".improvement[open] .diff").count())
    assert.ok(await page.getByLabel("Request changes").isDisabled())
    await unlockBookmark(page,api)
    await page.getByLabel("Request changes").focus()
    assert.ok(await page.locator("#changes").evaluate(e=>e===document.activeElement))
    await page.setViewportSize({width:1440,height:960})
    await download(1,12,true)
    await page.getByLabel("Request changes").fill("14 pt body")
    await button("Apply changes").click()
    await count(1)
    await page.waitForFunction(()=>window.scrollY===0)
    await toggleSettings()
    await visible("Selected standard")
    await download(2,14,true)
    assert.deepEqual(errors,[])
  } finally {
    await browser.close()
  }
})

test("P18 title-page boundaries in Chromium, DOCX and the rendered PDF",async t=>{
  const api = await localServer(scriptedProvider(),undefined,"mock")
  t.after(()=>api.close())
  const web = await createServer({root:"apps/web",
    server:{host:"127.0.0.1",port:0,hmr:false,proxy:{"/api/":api.base}}})
  t.after(()=>web.close())
  await web.listen()
  const browser = await chromium.launch()
  t.after(()=>browser.close())
  const page = await browser.newPage()
  const button = (name:string)=>page.getByRole("button",{name,exact:true})
  const count = (n:number)=>page.getByText("Follow-up requests used: "+n+"/10",{exact:true}).waitFor({timeout:60_000})
  async function download(format:string) {
    const [file] = await Promise.all([page.waitForEvent("download"),button("Download "+format).click()])
    return readFile(await file.path())
  }
  const {getDocument} = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const dir = "artifacts/browser/title"
  await mkdir(dir,{recursive:true})
  async function pages(bytes:Uint8Array) {
    const task = getDocument({data:Uint8Array.from(bytes),verbosity:0})
    try {
      const pdf = await task.promise
      const result:string[] = []
      for (let n=1;n<=pdf.numPages;n++) {
        const content = await (await pdf.getPage(n)).getTextContent()
        result.push(content.items.map(item=>"str" in item ? item.str : "").join("").replace(/\s/g,""))
      }
      return result
    } finally { await task.destroy() }
  }
  for (const [boundary,opening] of [
    ["missing","Wstęp"],["missing",""],["missing","Streszczenie"],["missing","Spis treści"],
    ["manual","Wstęp"],["before","Wstęp"],
    ["section","Wstęp"],["ambiguous","Wstęp"],["single",""],
  ] as const) {
    await page.goto(web.resolvedUrls!.local[0]!)
    const input = titleFixture(boundary,opening)
    await page.getByLabel("Manuscript").setInputFiles({
      name:"Title.docx",mimeType:"application/octet-stream",buffer:Buffer.from(input),
    })
    const standard = opening==="Streszczenie" || opening==="Spis treści"
    if (standard) await page.getByLabel("Formatting standard").selectOption("apa7-pl")
    else await page.getByLabel("Instructions",{exact:true}).fill("12 pt body")
    await button("Format document").click()
    await count(0)
    await unlockBookmark(page,api)
    async function verify(size:number,revision="initial") {
      const single = boundary==="single"
      const unsafe = boundary==="ambiguous"
      const separated = !single && !unsafe
      const title = single ? "Analizadanych" : "AkademiaBadawczaJanPrzykładowyPracamagisterskaAnalizadanychWarszawa2026"
      const body = opening.replace(/\s/g,"")+"Zażółćgęśląjaźń."
      const pdf = await download("PDF")
      const docx = await download("DOCX")
      const path = [dir+"/"+boundary,opening || "prose",revision].join("-")
      await writeFile(path+".pdf",pdf)
      await writeFile(path+".docx",docx)
      assert.deepEqual(await pages(pdf),separated ? [title,body] : [title+body],boundary)
      const {doc} = inspect(docx)
      const paragraphs = Array.from(doc.getElementsByTagName("w:p"))
      const prose = paragraphs.at(-1)!
      if (opening!=="Spis treści") assert.equal(prose.getElementsByTagName("w:sz")[0]?.getAttribute("w:val"),String(size*2))
      const first = opening ? paragraphs.at(-2)! : prose
      if (standard) assert.equal(first.getElementsByTagName("w:pStyle")[0]?.getAttribute("w:val"),"Heading1")
      const before = Number(boundary==="missing" || boundary==="before")
      assert.equal(doc.getElementsByTagName("w:pageBreakBefore").length,before)
      assert.equal(first.getElementsByTagName("w:pageBreakBefore").length,before)
      assert.equal(doc.getElementsByTagName("w:br").length,Number(boundary==="manual"))
      assert.equal(doc.getElementsByTagName("w:sectPr").length,boundary==="section" ? 2 : 1)
      const reminder = page.getByText(/Check the title page in Word against your institution/)
      assert.equal(await reminder.count(),Number(!single))
      if (!single) assert.ok(await reminder.isVisible())
      assert.equal(await page.getByText(/Check the title page separation in Word/).count(),Number(unsafe))
    }
    await verify(12)
    if (boundary==="missing" && opening==="Wstęp") {
      await page.getByLabel("Request changes").fill("14 pt body")
      await button("Apply changes").click()
      await count(1)
      await verify(14,"adjusted")
      page.once("dialog",dialog=>dialog.accept())
      await Promise.all([page.waitForResponse(r=>r.url().endsWith("/undo")),button("Undo").click()])
      await page.locator("button:disabled").filter({hasText:"Undo"}).waitFor()
      await verify(12,"undo")
    }
    page.once("dialog",dialog=>dialog.accept())
    await button("Delete session").click()
    await button("Format document").waitFor()
  }
})
