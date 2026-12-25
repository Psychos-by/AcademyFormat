import { test } from "node:test"
import assert from "node:assert/strict"
import { Store, type Settings } from "@academy/persistence"
import { payments } from "../packages/server/src/payments.ts"
import { temporaryPostgres } from "./fixtures/postgres.ts"
import { MockPaymentProvider } from "./fixtures/payment.ts"

const sample:Settings = {
  schemaVersion:1, analysisVersion:"v1", roles:[], rules:[], operations:[], guides:[],
}
const bytes = Buffer.from("synthetic")
const derivatives = { watermarked:Buffer.from("marked"),originalWatermarked:Buffer.from("before"),report:{} }

test("P24 orders and paid access", async t => {
  const db = temporaryPostgres()
  let store = new Store(db.config,db.root,"mock")
  t.after(async () => { await store.close(); db.stop() })
  await store.migrate()
  const provider = new MockPaymentProvider()
  const catalog = { PLN:1234, EUR:567 }
  let service = payments(store,provider,catalog)
  async function ready() {
    const owner = await store.createSession()
    await store.upload(owner,"original",bytes)
    await store.enqueue(owner,sample)
    await store.publish((await store.claim())!.lease,bytes,bytes,derivatives)
    return owner
  }

  await t.test("only configured prices and a validated current result",async () => {
    const owner = await store.createSession()
    for (const PLN of [0,-1,0.5,2**31]) assert.throws(()=>payments(store,provider,{ PLN }))
    assert.throws(()=>payments(store,provider,{}).reserve(owner,"PLN"))
    await assert.rejects(service.reserve(owner,"EUR"))
    await assert.rejects(service.reserve("wrong","PLN"))
    assert.equal(db.sql("SELECT count(*) FROM payment_orders"),"0")
    await store.revoke(owner)
  })

  const a = await ready()
  db.sql("UPDATE sessions SET change_count=4")
  const deadline = (await store.status(a)).expiresAt
  const b = await ready()
  const [order,retry] = await Promise.all([service.reserve(a,"PLN"),service.reserve(a,"PLN")])
  await t.test("one durable quote per session",async () => {
    assert.deepEqual(order,retry)
    assert.equal(order.amount,catalog.PLN)
    assert.deepEqual(await payments(store,provider,{ PLN:999 }).reserve(a,"PLN"),order)
    await assert.rejects(service.reserve(a,"EUR"))
    assert.equal(db.sql("SELECT count(*) FROM payment_orders"),"1")
  })
  const other = await service.reserve(b,"EUR")
  await t.test("unverified and mismatched payments stay locked",async () => {
    await assert.rejects(service.reconcile(order.id))
    for (const status of ["pending","cancelled","failed","refunded"] as const) {
      provider.set(order,{ status })
      assert.equal(await service.reconcile(order.id),"unpaid")
    }
    for (const mismatch of [{ id:other.id },{ mode:"live" },{ amount:1 },{ currency:"EUR" },{ paymentId:"" }] as const) {
      provider.set(order,mismatch)
      await assert.rejects(service.reconcile(order.id))
    }
    assert.equal(await store.hasAccess(a,"mock"),false)
    assert.equal((await store.status(a)).changeCount,4)
  })

  await t.test("one grant survives races, restart and replay without replenishing edits",async () => {
    provider.set(order)
    assert.deepEqual((await Promise.all([service.reconcile(order.id),service.reconcile(order.id)])).sort(),
      ["duplicate","paid"])
    assert.equal(await store.hasAccess(a,"mock"),true)
    assert.equal(await store.hasAccess(a,"live"),false)
    await assert.rejects(service.reserve(a,"PLN"))
    const initial = await store.status(a)
    assert.deepEqual(initial.expiresAt,deadline)
    assert.equal(initial.changeCount,0)
    await store.enqueue(a,sample,initial.currentId)
    await store.publish((await store.claim())!.lease,bytes,bytes,derivatives)
    await store.close()
    db.pg("restart","-m","fast")
    store = new Store(db.config,db.root,"mock")
    service = payments(store,provider,catalog)
    assert.equal(await service.reconcile(order.id),"duplicate")
    assert.equal(await store.hasAccess(a,"mock"),true)
    assert.equal((await store.status(a)).changeCount,1)
    let parent = (await store.status(a)).currentId
    for (let count=2; count<=10; count++) {
      parent = await store.enqueue(a,sample,parent)
      await store.publish((await store.claim())!.lease,bytes,bytes,derivatives)
      assert.equal((await store.status(a)).changeCount,count)
    }
    assert.equal(await service.reconcile(order.id),"duplicate")
    await assert.rejects(store.enqueue(a,sample,parent),/Correction limit/)
    provider.set(order,{ paymentId:"another_charge" })
    await assert.rejects(service.reconcile(order.id),/Conflicting payment/)
    provider.set(order)
    provider.set(other,{ paymentId:(await provider.lookup(order.id)).paymentId })
    await assert.rejects(service.reconcile(other.id))
    assert.equal(await store.hasAccess(b,"mock"),false)
    await store.revoke(a)
    await assert.rejects(store.hasAccess(a,"mock"))
  })

  for (const reason of ["delete","expire"]) {
    await t.test("late payment after "+reason+" retains only a review record",async () => {
      const owner = reason==="delete" ? b : await ready()
      const late = await service.reserve(owner,"EUR")
      if (reason==="delete") await store.revoke(owner)
      else db.sql("UPDATE sessions SET expires_at=now()-interval '1 second'")
      provider.set(late)
      assert.equal(await service.reconcile(late.id),"review")
      await assert.rejects(store.hasAccess(owner,"mock"))
      await store.cleanup()
      assert.equal(await service.reconcile(late.id),"duplicate")
      assert.equal(db.sql("SELECT count(*) FROM sessions"),"0")
      assert.equal(db.sql("SELECT count(*) FROM payment_orders WHERE session_id IS NOT NULL"),"0")
    })
  }
})
