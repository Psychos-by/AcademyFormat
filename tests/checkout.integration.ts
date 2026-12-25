import { test } from "node:test"
import assert from "node:assert/strict"
import { Store } from "@academy/persistence"
import { stripeCheckout } from "../packages/server/src/stripe.ts"
import { createApi } from "../packages/server/src/api.ts"
import { checkout, type CheckoutAttempt, type CheckoutProvider, type CheckoutSession } from "../packages/server/src/payments.ts"
import { temporaryPostgres } from "./fixtures/postgres.ts"

test("P25 hosted checkout uses one durable server quote and never grants access", async t => {
  const db = temporaryPostgres()
  const store = new Store(db.config,db.root,"test")
  t.after(async () => { await store.close(); db.stop() })
  await store.migrate()
  const owner = await store.createSession()
  const attempts = new Map<string,CheckoutAttempt>()
  let status:CheckoutSession["status"] = "open"
  let loseResponse = false
  let duringLookup = async () => {}
  const provider:CheckoutProvider = {
    mode:"test",
    async create(attempt) {
      const previous = attempts.get(attempt.attemptId)
      if (previous) assert.deepEqual(previous,attempt)
      attempts.set(attempt.attemptId,attempt)
      if (loseResponse) throw Error("sensitive provider error")
      return {id:"cs_test_"+attempt.attemptId,status:"open",url:"stale"}
    },
    async retrieve(attempt) {
      await duringLookup()
      const id = "cs_test_"+attempt.attemptId
      assert.equal(attempt.checkoutId,id)
      return status==="open" ? {id,status,url:"https://checkout.stripe.com/c/pay/"+id} : {id,status}
    },
  }
  const service = (PLN:number) => checkout(store,provider,{ PLN,EUR:990 },"https://example.org")
  for (const origin of ["http://example.org","https://example.org/foo","https://user@example.org"])
    assert.throws(()=>checkout(store,provider,{PLN:2300},origin))
  const app = createApi(store,"offline",undefined,service(2300))
  t.after(()=>app.close())
  const post = (payload:Record<string,unknown>,credential=owner) => app.inject({
    method:"POST",url:"/api/checkout",headers:{authorization:"Bearer "+credential,host:"evil.example"},payload,
  })
  const pl = {currency:"PLN"}
  assert.equal((await post(pl)).statusCode,404)
  await store.upload(owner,"original",Buffer.from("synthetic"))
  const job = await store.enqueue(owner,{schemaVersion:1,analysisVersion:"v1",roles:[],rules:[],operations:[],guides:[]})
  const bytes = Buffer.from("result")
  await store.publish((await store.claim())!.lease,bytes,bytes,{watermarked:bytes,originalWatermarked:bytes,report:{}})
  assert.equal((await post(pl,"invalid")).statusCode,404)
  for (const payload of [{...pl,amount:1},{...pl,returnUrl:"https://evil.example"},{currency:"USD"}])
    assert.equal((await post(payload)).statusCode,400)
  assert.equal(attempts.size,0)

  const [a,b] = await Promise.all([post(pl),post(pl)])
  assert.equal(a.statusCode,200)
  assert.equal(a.body,b.body)
  assert.equal(a.headers["cache-control"],"private, no-store")
  assert.equal(attempts.size,1)
  const first = [...attempts.values()][0]!
  assert.equal(first.amount,2300)
  assert.equal(first.currency,"PLN")
  assert.equal(first.returnUrl,"https://example.org/?job="+job)
  assert.deepEqual(a.json(),{url:"https://checkout.stripe.com/c/pay/cs_test_"+first.attemptId})
  assert.deepEqual(await service(3000)(owner,"PLN"),a.json())
  assert.equal((await post({currency:"EUR"})).statusCode,404)
  status = "complete"
  assert.equal((await post(pl)).statusCode,409)
  assert.equal(attempts.size,1)
  assert.equal((await store.status(owner)).paid,false)

  status = "expired"
  loseResponse = true
  const lost = await post(pl)
  assert.equal(lost.statusCode,503)
  assert.doesNotMatch(lost.body,/sensitive/)
  assert.equal(attempts.size,2)
  status = "open"
  loseResponse = false
  const recovered = await service(3000)(owner,"PLN")
  assert.notDeepEqual(recovered,a.json())
  assert.equal(attempts.size,2)
  assert.equal([...attempts.values()][1]!.amount,2300)
  assert.equal((await store.status(owner)).paid,false)
  duringLookup = async ()=>{ throw Error("offline") }
  assert.equal((await post(pl)).statusCode,503)
  assert.equal(attempts.size,2)
  duringLookup = ()=>store.revoke(owner)
  assert.equal((await post(pl)).statusCode,404)
})

test("P25 Stripe transport with PostgreSQL caps expiry and blocks ambiguous retries",async t=>{
  const db = temporaryPostgres()
  const store = new Store(db.config,db.root,"test")
  t.after(async()=>{ await store.close(); db.stop() })
  await store.migrate()
  const owner = await store.createSession()
  const bytes = Buffer.from("synthetic")
  await store.upload(owner,"original",bytes)
  await store.enqueue(owner,{schemaVersion:1,analysisVersion:"v1",roles:[],rules:[],operations:[],guides:[]})
  await store.publish((await store.claim())!.lease,bytes,bytes,{watermarked:bytes,originalWatermarked:bytes,report:{}})
  let calls = 0
  let response:Record<string,unknown> = {}
  const id = "cs_test_synthetic"
  const url = "https://checkout.stripe.com/c/pay/"+id
  const provider = stripeCheckout("sk_test_synthetic",async (input,init)=>{
    calls++
    const request = new Request(input,init)
    if (request.method==="POST") {
      const body = await request.formData()
      response = {
        object:"checkout.session",mode:"payment",ui_mode:"hosted_page",livemode:false,
        amount_total:890,currency:"eur",status:"open",payment_status:"unpaid",url,id,
        metadata:{attempt_id:request.headers.get("Idempotency-Key")},
        client_reference_id:body.get("client_reference_id"),success_url:body.get("success_url"),
        cancel_url:body.get("cancel_url"),expires_at:Number(body.get("expires_at")),
      }
    }
    return Response.json(response)
  })
  const start = checkout(store,provider,{EUR:890},"https://example.test")
  await assert.rejects(start(owner,"PLN"))
  db.sql("UPDATE sessions SET expires_at=now()+interval '30 minutes'")
  await assert.rejects(start(owner,"EUR"))
  assert.equal(calls,0)
  db.sql("UPDATE sessions SET expires_at=now()+interval '45 minutes'")
  assert.deepEqual(await start(owner,"EUR"),{url})
  assert.equal(calls,2)
  assert.equal(response.expires_at,Math.floor((await store.status(owner)).expiresAt.getTime()/1000))
  db.sql("UPDATE checkout_attempts SET checkout_id=NULL, expires_at=now()-interval '24 hours'")
  await assert.rejects(start(owner,"EUR"))
  assert.equal(calls,2)
  assert.equal((await store.status(owner)).paid,false)
})
