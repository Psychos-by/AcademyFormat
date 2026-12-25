import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { createServer } from "vite"
import { Store } from "@academy/persistence"
import { createApi, workOnce } from "@academy/server"
import { checkout, type CheckoutAttempt } from "../packages/server/src/payments.ts"
import { settlement } from "../packages/server/src/settlement.ts"
import { fixture } from "./fixtures/docx.ts"
import { temporaryPostgres } from "./fixtures/postgres.ts"
import { scriptedProvider } from "./fixtures/provider.ts"

const prices = {PLN:1234,EUR:890}
const origin = "https://example.test"
const hosted = "https://checkout.stripe.com/c/pay/"

for (const mobile of [false,true]) test("P28 checkout and recovery on "+(mobile?"mobile":"desktop"),async t=>{
  const pg = temporaryPostgres()
  const store = new Store(pg.config,pg.root,"test")
  const attempts = new Map<string,CheckoutAttempt>()
  const open = (id:string)=>({id,status:"open" as const,url:hosted+id})
  const start = checkout(store,{
    mode:"test",
    async create(attempt) {
      const id = "cs_test_"+(attempts.size+1)
      attempts.set(id,attempt)
      return open(id)
    },
    async retrieve(attempt) { return open(attempt.checkoutId!) },
  },prices,origin)
  let result:Parameters<Store["settle"]>[1] = {status:"open"}
  let offline = false
  const payment = settlement(store,async ()=>{
    if (offline) throw Error("Provider unavailable")
    return result
  },"whsec_synthetic",prices,"help@example.test")
  const app = createApi(store,"offline",undefined,start,payment)
  t.after(async()=>{ await app.close(); await store.close(); pg.stop() })
  await store.migrate()
  const base = await app.listen({host:"127.0.0.1",port:0})
  const web = await createServer({root:"apps/web",
    server:{host:"127.0.0.1",port:0,hmr:false,proxy:{"/api/":base}}})
  t.after(()=>web.close())
  await web.listen()
  const local = web.resolvedUrls!.local[0]!
  const browser = await chromium.launch()
  t.after(()=>browser.close())
  const page = await browser.newPage({isMobile:mobile,hasTouch:mobile,
    viewport:mobile ? {width:390,height:844} : {width:1440,height:960}})
  page.setDefaultTimeout(15_000)
  const errors:string[] = []
  page.on("pageerror",error=>errors.push(error.message))
  // Keep the entire journey offline. Simulate cross-site navigation back to the original bookmark.
  await page.route("**/*",route=>{
    const url = route.request().url()
    if (url.startsWith(local)) return route.continue()
    const attempt = url.startsWith(hosted) && attempts.get(url.slice(hosted.length))
    if (!attempt) return route.abort()
    return route.fulfill({contentType:"text/html",
      body:'<a href="'+attempt.returnUrl.replace(origin+"/",local)+'">Return to manuscript</a>'})
  })
  const button = (name:string)=>page.getByRole("button",{name,exact:true})
  const fits = async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  const locked = async()=>{
    for (const name of ["Download DOCX","Download PDF","Apply changes","Undo"])
      assert.ok(await button(name).isDisabled(),name)
    assert.ok(await page.getByLabel("Request changes").isDisabled())
    assert.ok(await button("Delete session").isEnabled())
    await fits()
  }
  await page.goto(local)
  await page.locator(".offer").filter({hasText:"12.34 PLN"}).filter({hasText:"8.90 EUR"}).waitFor()
  await fits()
  await page.getByLabel("Manuscript").setInputFiles({
    name:"Sample.docx",mimeType:"application/octet-stream",buffer:Buffer.from(fixture("AB")),
  })
  await page.getByLabel("Instructions",{exact:true}).fill("12 pt body text and minimal table borders")
  await button("Format document").click()
  await page.waitForURL(/\?job=[a-f0-9-]{36}$/)
  const bookmark = page.url()
  const id = new URL(bookmark).searchParams.get("job")!
  const cookie = (await page.context().cookies()).find(entry=>entry.name==="resume_"+id)
  assert.ok(cookie?.httpOnly)
  assert.ok(await workOnce(store,scriptedProvider()))
  await button("Unlock with Stripe").waitFor()
  const deadline = await page.locator("time").first().getAttribute("datetime")
  assert.ok(deadline)
  await locked()
  const currency = mobile ? "EUR" : "PLN"
  await page.getByLabel("Currency").selectOption(currency)
  const panel = page.locator(".checkout")
  const status = (text:string)=>panel.getByRole("status").filter({hasText:text}).waitFor()
  await panel.getByRole("link",{name:"help@example.test"}).waitFor()
  await page.locator('canvas[aria-label="Thumbnail 1"]').waitFor()
  await page.screenshot({path:"artifacts/browser/checkout-"+(mobile?"mobile":"desktop")+".png",fullPage:true})

  async function visit(name:string,index:number,next:typeof result) {
    await button(name).click()
    const sessionId = "cs_test_"+index
    await page.waitForURL(hosted+sessionId)
    assert.equal(attempts.size,index)
    const attempt = attempts.get(sessionId)!
    assert.equal(attempt.currency,currency)
    assert.equal(attempt.amount,prices[currency])
    assert.equal(attempt.returnUrl,origin+"/?job="+id)
    result = next
    await page.getByRole("link",{name:"Return to manuscript"}).click()
    await page.waitForURL(bookmark)
  }

  await visit("Unlock with Stripe",1,{status:"open"})
  await status("Checkout incomplete")
  await locked()
  offline = true
  await button("Check payment").click()
  await panel.getByRole("alert").filter({hasText:"verify payment"}).waitFor()
  assert.ok(await button("Resume checkout").isDisabled())
  offline = false
  await button("Check payment").click()
  await visit("Resume checkout",1,{status:"failed"})
  await status("Payment failed")
  await locked()
  await visit("Try again",2,{status:"expired"})
  await status("Checkout expired")
  await locked()
  await visit("Try again",3,{status:"pending"})
  await status("Payment pending")
  await locked()
  for (const name of ["Try again","Resume checkout","Unlock with Stripe"])
    assert.ok(!await button(name).isVisible() || await button(name).isDisabled())
  result = {status:"paid",paymentId:"pi_synthetic"}
  await button("Check payment").click()
  await page.getByText("Both files are watermark-free.").waitFor()
  await page.getByText("Follow-up requests used: 0/10",{exact:true}).waitFor()
  assert.equal(await page.locator("time").first().getAttribute("datetime"),deadline)
  assert.ok(await page.getByLabel("Request changes").isEnabled())
  assert.equal(attempts.size,3)
  const {report} = await store.revision(cookie.value,id)
  for (const [label,hash] of [["Download DOCX",report.documentHash],["Download PDF",report.previewHash]] as const) {
    const [download] = await Promise.all([page.waitForEvent("download"),button(label).click()])
    assert.equal(createHash("sha256").update(await readFile(await download.path())).digest("hex"),hash)
  }
  await fits()
  // No webhook while away. Reopening a paid bookmark should reconcile a missed refund.
  await page.goto("about:blank")
  result = {status:"refunded",paymentId:"pi_synthetic"}
  await page.goto(bookmark)
  await status("Payment refunded")
  await locked()
  assert.equal(await panel.getByRole("button",{name:/unlock|try again|resume/i}).count(),0)
  assert.deepEqual(errors,[])
})
