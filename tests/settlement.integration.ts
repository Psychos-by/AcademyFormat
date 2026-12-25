import { spawnSync } from "node:child_process"
import { test } from "node:test"
import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { Store, type Settings } from "@academy/persistence"
import { createApi } from "../packages/server/src/api.ts"
import { checkout, type CheckoutAttempt } from "../packages/server/src/payments.ts"
import { settlement } from "../packages/server/src/settlement.ts"
import { stripeSettlement } from "../packages/server/src/stripe.ts"
import { temporaryPostgres } from "./fixtures/postgres.ts"

const secret = "whsec_abcdefghijklmnop123456789"
const prices = {PLN:1234}
const origin = "https://example.test"
const sample:Settings = {schemaVersion:1,analysisVersion:"v1",roles:[],rules:[],operations:[],guides:[]}
const bytes = Buffer.from("synthetic")
const derivatives = {watermarked:bytes,originalWatermarked:bytes,report:{}}

function event(attempt:CheckoutAttempt,id:string,eventId:string,type:string) {
  return signed(eventId,type,{object:"checkout.session",id,metadata:{attempt_id:attempt.attemptId},payment_status:"paid"})
}

function signed(eventId:string,type:string,object:Record<string,unknown>) {
  // Whitespace is significant to the signature. A parse/stringify round trip must fail.
  const body = JSON.stringify({object:"event",id:eventId,livemode:false,type,data:{object}},null,2)
  const time = Math.floor(Date.now()/1000)
  const mac = createHmac("sha256",secret).update(time+"."+body).digest("hex")
  return {method:"POST",url:"/api/stripe/webhook",payload:body,
    headers:{"content-type":"application/json","stripe-signature":`t=${time},v1=${mac}`}} as const
}

function session(attempt:CheckoutAttempt,id:string,state:"pending"|"paid"|"failed",refunded=0) {
  const amount = attempt.amount
  const currency = attempt.currency.toLowerCase()
  const paymentId = "pi_"+id.slice(8)
  const intent = {object:"payment_intent",id:paymentId,livemode:false,amount,currency}
  const paid = {...intent,status:"succeeded",amount_received:amount,latest_charge:{
    id:"ch_"+id.slice(8),object:"charge",livemode:false,status:"succeeded",paid:true,captured:true,
    amount,amount_captured:amount,amount_refunded:refunded,refunded:refunded===amount,currency,payment_intent:paymentId,
  }}
  const failed = {...intent,status:"requires_payment_method",amount_received:0,latest_charge:null}
  return {id,object:"checkout.session",mode:"payment",ui_mode:"hosted_page",livemode:false,
    amount_total:amount,currency,client_reference_id:attempt.id,metadata:{attempt_id:attempt.attemptId},
    expires_at:attempt.expiresAt,success_url:attempt.returnUrl,cancel_url:attempt.returnUrl,
    status:"complete",url:null,payment_status:state==="paid"?"paid":"unpaid",
    payment_intent:state==="paid"?paid:state==="failed"?failed:null,
  }
}

test("P26 and P29 signed events and owner checks share durable settlement",async t=>{
  const db = temporaryPostgres()
  let store = new Store(db.config,db.root,"test")
  const sessions = new Map<string,ReturnType<typeof session>>()
  let requests = 0
  const lookup = stripeSettlement("sk_test_synthetic",async input=>{
    requests++
    const id = new URL(String(input)).pathname.split("/").at(-1)!
    return sessions.has(id) ? Response.json(sessions.get(id)) : new Response("sensitive",{status:503})
  })
  function server() {
    const next = {id:"cs_test_retry",status:"open",url:"https://checkout.stripe.com/c/pay/cs_test_retry"} as const
    const start = checkout(store,{mode:"test",create:async()=>next,retrieve:async()=>next},prices,origin)
    return createApi(store,"offline",undefined,start,settlement(store,lookup,secret,prices))
  }
  let app = server()
  t.after(async()=>{ await app.close(); await store.close(); db.stop() })
  await store.migrate()
  async function ready() {
    const owner = await store.createSession()
    await store.upload(owner,"original",bytes)
    const job = await store.enqueue(owner,sample)
    await store.publish((await store.claim())!.lease,bytes,bytes,derivatives)
    const order = await store.reserveOrder(owner,{mode:"test",currency:"PLN",amount:prices.PLN})
    const attempt = await store.checkoutAttempt(owner,order,origin)
    return {owner,attempt,job}
  }
  const check = (owner:string)=>app.inject({method:"POST",url:"/api/payment",headers:{authorization:"Bearer "+owner}})
  const {owner,attempt,job} = await ready()
  const stranger = await store.createSession()
  const download = (credential:string)=>app.inject({method:"GET",url:"/api/revisions/"+job+"/download",
    headers:{authorization:"Bearer "+credential}})
  const id = "cs_test_delayed"
  const completed = event(attempt,id,"evt_completed","checkout.session.completed")
  const success = event(attempt,id,"evt_paid","checkout.session.async_payment_succeeded")
  const deadline = (await store.status(owner)).expiresAt

  await t.test("signature precedes lookup and failures remain retryable",async()=>{
    assert.equal((await app.inject({...completed,payload:completed.payload+" "})).statusCode,400)
    assert.equal((await check("invalid")).statusCode,404)
    assert.equal((await check(stranger)).json().status,"locked")
    assert.equal(requests,0)
    const unavailable = await app.inject(completed)
    assert.ok(unavailable.statusCode>=500)
    assert.doesNotMatch(unavailable.body,/sensitive/)
    assert.equal(requests,1)
    sessions.set(id,{...session(attempt,id,"paid"),amount_total:1})
    assert.ok((await app.inject(completed)).statusCode>=400)
    assert.equal(db.sql("SELECT count(*) FROM payment_events"),"0")
    assert.equal((await store.status(owner)).paid,false)
  })

  await t.test("a signed event repairs the missing checkout ID but an unpaid completion stays locked",async()=>{
    sessions.set(id,session(attempt,id,"pending"))
    assert.equal((await app.inject(completed)).statusCode,200)
    assert.equal(db.sql("SELECT checkout_id FROM checkout_attempts"),id)
    const response = await check(owner)
    assert.equal(response.headers["cache-control"],"private, no-store")
    assert.equal(response.json().status,"pending")
    assert.equal((await store.status(owner)).paid,false)
    assert.equal((await download(owner)).statusCode,404)
    await assert.rejects(store.enqueue(owner,sample,job))
  })

  await t.test("delayed success after restart unlocks exactly once with the browser closed",async()=>{
    await app.close()
    await store.close()
    db.pg("restart","-m","fast")
    store = new Store(db.config,db.root,"test")
    app = server()
    sessions.set(id,session(attempt,id,"paid"))
    const replies = await Promise.all([app.inject(success),app.inject(success)])
    assert.deepEqual(replies.map(r=>r.statusCode),[200,200])
    assert.equal(db.sql("SELECT count(*) FROM payment_events"),"2")
    const result = await store.status(owner)
    assert.equal(result.paid,true)
    assert.equal(result.changeCount,0)
    assert.deepEqual(result.expiresAt,deadline)
    assert.equal((await store.status(stranger)).paid,false)
    assert.deepEqual((await download(owner)).rawPayload,bytes)
    assert.equal((await download(stranger)).statusCode,404)
    await store.enqueue(owner,sample,job)
    await store.publish((await store.claim())!.lease,bytes,bytes,derivatives)
    for (const replay of [completed,success,event(attempt,id,"evt_reordered","checkout.session.completed")])
      assert.equal((await app.inject(replay)).statusCode,200)
    assert.equal((await check(owner)).json().status,"paid")
    assert.equal((await store.status(owner)).changeCount,1)
  })

  await t.test("a missed webhook can be recovered only by the owner",async()=>{
    const missed = await ready()
    const otherId = "cs_test_missed"
    await store.bindCheckout(missed.owner,missed.attempt.attemptId,otherId)
    sessions.set(otherId,session(missed.attempt,otherId,"paid"))
    assert.equal((await check(stranger)).json().status,"locked")
    assert.equal((await store.status(missed.owner)).paid,false)
    assert.equal((await check(missed.owner)).json().status,"paid")
    assert.equal((await store.status(missed.owner)).paid,true)
  })

  await t.test("terminal failure stays locked and permits a fresh checkout for the same order",async()=>{
    const failed = await ready()
    const failedId = "cs_test_failed"
    await store.bindCheckout(failed.owner,failed.attempt.attemptId,failedId)
    sessions.set(failedId,session(failed.attempt,failedId,"failed"))
    for (let i=0;i<2;i++) assert.equal((await check(failed.owner)).json().status,"failed")
    assert.equal((await store.status(failed.owner)).paid,false)
    const retry = await app.inject({method:"POST",url:"/api/checkout",
      headers:{authorization:"Bearer "+failed.owner},payload:{currency:"PLN"}})
    assert.equal(retry.statusCode,200)
    assert.equal(db.sql("SELECT order_id FROM checkout_attempts WHERE checkout_id='cs_test_retry' AND NOT expired"),
      failed.attempt.id)
  })

  const support = settlement(store,lookup,secret,prices)
  function refund(attempt:CheckoutAttempt,id:string,amount=attempt.amount) {
    const current = session(attempt,id,"paid",amount)
    sessions.set(id,current)
    return signed("evt_"+id+amount,"charge.refunded",current.payment_intent!.latest_charge!)
  }

  await t.test("refund delivered before checkout confirmation stays retryable and never grants access",async()=>{
    const {owner,attempt} = await ready()
    const id = "cs_test_early"
    const full = refund(attempt,id)
    assert.equal((await app.inject(full)).statusCode,503)
    const success = event(attempt,id,"evt_early","checkout.session.completed")
    assert.equal((await app.inject(success)).statusCode,200)
    assert.equal((await store.status(owner)).paid,false)
    assert.equal((await app.inject(full)).statusCode,200)
    assert.equal((await check(owner)).json().status,"refunded")
  })

  await t.test("full refund revokes in-flight and future access without removing the preview",async()=>{
    const {owner,attempt,job} = await ready()
    const id = "cs_test_revoke"
    sessions.set(id,session(attempt,id,"paid"))
    const paid = event(attempt,id,"evt_revoke","checkout.session.completed")
    assert.equal((await app.inject(paid)).statusCode,200)
    assert.equal((await app.inject(refund(attempt,id,1))).statusCode,200)
    assert.equal((await store.status(owner)).paid,true)
    const revision = await store.enqueue(owner,sample,job)
    await store.publish((await store.claim())!.lease,bytes,bytes,derivatives)
    assert.equal((await store.status(owner)).canUndo,true)
    const child = await store.enqueue(owner,sample,revision)
    const {lease} = (await store.claim())!
    const full = refund(attempt,id)
    for (const notification of [full,full,paid]) assert.equal((await app.inject(notification)).statusCode,200)
    // An earlier GET could also finish after the refund with a new event ID.
    sessions.set(id,session(attempt,id,"paid"))
    assert.equal((await app.inject(event(attempt,id,"evt_stale","checkout.session.completed"))).statusCode,200)
    assert.equal((await check(owner)).json().status,"refunded")
    assert.equal(await store.renew(lease),false)
    await assert.rejects(store.publish(lease,bytes,bytes,derivatives))
    assert.equal((await store.revision(owner,child)).state,"FAILED")
    const current = await store.status(owner)
    assert.equal(current.paid,false)
    assert.equal(current.currentId,revision)
    assert.equal(current.changeCount,1)
    assert.equal(current.canUndo,false)
    await assert.rejects(store.retry(owner,child))
    await assert.rejects(store.enqueue(owner,sample,revision))
    await assert.rejects(store.undo(owner,revision))
    await assert.rejects(store.reserveOrder(owner,{mode:"test",currency:"PLN",amount:prices.PLN}))
    for (const kind of ["pdf","document"] as const) await assert.rejects(store.downloadFile(owner,revision,kind))
    assert.deepEqual((await store.downloadFile(owner,revision,"preview")).bytes,bytes)
  })

  await t.test("operator CLI repairs a missing ID and rechecks without disclosing payment data",async()=>{
    const {owner,attempt} = await ready()
    const id = "cs_test_operator"
    // Replace fetch before importing the real launcher. No external traffic or credentials.
    const preload = "data:text/javascript,"+encodeURIComponent(
      "globalThis.fetch = async () => Response.json(JSON.parse(process.env.SYNTHETIC_SESSION))")
    function run(refund:number,...args:string[]) {
      return spawnSync(process.execPath,["--import",preload,"packages/server/src/reconcile.ts",attempt.attemptId,...args],{
        encoding:"utf8",env:{
          DATABASE_URL:"postgresql://academy@localhost/postgres?host="+encodeURIComponent(db.temp),
          ACADEMY_STRIPE_TEST_KEY:"sk_test_synthetic",ACADEMY_CHECKOUT_ORIGIN:origin,
          ACADEMY_STRIPE_WEBHOOK_SECRET:secret,ACADEMY_PRICE_PLN:String(prices.PLN),
          SYNTHETIC_SESSION:JSON.stringify(session(attempt,id,"paid",refund)),
        },
      })
    }
    const invalid = run(0,"cs_test_wrong")
    assert.equal(invalid.status,1)
    assert.doesNotMatch(invalid.stderr,/synthetic|operator|whsec|example.test/)
    assert.equal((await store.status(owner)).paid,false)
    const paid = run(0,id)
    assert.equal(paid.status,0)
    assert.equal(paid.stdout.trim(),"Order paid Attempt paid")
    assert.equal((await store.status(owner)).paid,true)
    const revoked = run(attempt.amount)
    assert.equal(revoked.status,0)
    assert.equal(revoked.stdout.trim(),"Order refunded Attempt refunded")
    assert.equal((await store.status(owner)).paid,false)
  })

  await t.test("owner refresh reconciles a missed refund",async()=>{
    const {owner,attempt} = await ready()
    const id = "cs_test_refresh"
    sessions.set(id,session(attempt,id,"paid"))
    await support.reconcile({attemptId:attempt.attemptId},id)
    assert.equal((await store.status(owner)).paid,true)
    sessions.set(id,session(attempt,id,"paid",attempt.amount))
    assert.equal((await check(owner)).json().status,"refunded")
    assert.equal((await store.status(owner)).paid,false)
  })

  for (const reason of ["delete","expire"]) {
    await t.test("late payment after "+reason+" enters review until refunded",async()=>{
      const {owner,attempt,job} = await ready()
      const id = "cs_test_"+reason
      sessions.set(id,session(attempt,id,"paid"))
      if (reason==="delete") await store.revoke(owner)
      else db.sql(`UPDATE sessions SET expires_at=now()-interval '1 second' WHERE current_id='${job}'`)
      const paid = event(attempt,id,"evt_"+reason,"checkout.session.completed")
      if (reason==="delete") await support.reconcile({attemptId:attempt.attemptId},id)
      else assert.equal((await app.inject(paid)).statusCode,200)
      await store.cleanup()
      assert.equal((await app.inject(paid)).statusCode,200)
      const late = `SELECT reason FROM payment_review WHERE payment_id='pi_${reason}'`
      assert.equal(db.sql(late),"late")
      assert.equal(db.sql(`SELECT state FROM payment_orders WHERE id='${attempt.id}' AND session_id IS NULL`),"review")
      assert.equal((await app.inject(refund(attempt,id))).statusCode,200)
      assert.equal(db.sql(late),"")
      assert.equal(db.sql(`SELECT count(*) FROM revisions WHERE id='${job}'`),"0")
      await assert.rejects(store.status(owner))
    })
  }

  await t.test("an already refunded retired attempt cannot cancel a newer open checkout",async()=>{
    const {owner,attempt} = await ready()
    const first = "cs_test_retired"
    const second = "cs_test_replacement"
    sessions.set(first,session(attempt,first,"failed"))
    await support.reconcile({attemptId:attempt.attemptId},first)
    const retry = await store.checkoutAttempt(owner,attempt,origin)
    await store.bindCheckout(owner,retry.attemptId,second)
    sessions.set(first,session(attempt,first,"paid",attempt.amount))
    const late = event(attempt,first,"evt_retired","checkout.session.async_payment_succeeded")
    assert.equal((await app.inject(late)).statusCode,200)
    assert.equal((await store.paymentAttempt({attemptId:attempt.attemptId}))?.outcome,"refunded")
    assert.equal((await store.paymentAttempt({credential:owner}))?.state,"open")
    assert.equal((await store.status(owner)).paid,false)
    sessions.set(second,session(retry,second,"paid"))
    assert.equal((await check(owner)).json().status,"paid")
    assert.equal(db.sql(`SELECT payment_id FROM payment_orders WHERE id='${attempt.id}'`),"pi_replacement")
  })

  await t.test("refunding a duplicate charge on a retired attempt preserves the winning purchase",async()=>{
    const {owner,attempt,job} = await ready()
    const first = "cs_test_duplicate"
    const second = "cs_test_winner"
    sessions.set(first,session(attempt,first,"failed"))
    await support.reconcile({attemptId:attempt.attemptId},first)
    const retry = await store.checkoutAttempt(owner,attempt,origin)
    assert.notEqual(retry.attemptId,attempt.attemptId)
    sessions.set(second,session(retry,second,"paid"))
    await assert.rejects(support.reconcile({attemptId:attempt.attemptId},second))
    await support.reconcile({attemptId:retry.attemptId},second)
    await store.enqueue(owner,sample,job)
    await store.publish((await store.claim())!.lease,bytes,bytes,derivatives)
    sessions.set(first,session(attempt,first,"paid"))
    const duplicate = event(attempt,first,"evt_duplicate","checkout.session.async_payment_succeeded")
    assert.equal((await app.inject(duplicate)).statusCode,200)
    const review = "SELECT reason FROM payment_review WHERE payment_id='pi_duplicate'"
    assert.equal(db.sql(review),"duplicate")
    assert.equal((await app.inject(refund(attempt,first))).statusCode,200)
    assert.equal(db.sql(review),"")
    assert.equal((await check(owner)).json().status,"paid")
    assert.equal((await store.status(owner)).changeCount,1)
    assert.equal(db.sql(`SELECT payment_id FROM payment_orders WHERE id='${attempt.id}'`),"pi_winner")
  })
})
