import type { Order, Store } from "@academy/persistence"
import { z } from "zod"

const amount = z.int32().positive()
const prices = z.strictObject({ PLN:amount.optional(), EUR:amount.optional() })
const snapshot = z.strictObject({
  id:z.uuid(), mode:z.enum(["mock","test","live"]), paymentId:z.string().trim().min(1).max(255),
  currency:z.enum(["PLN","EUR"]), amount,
  status:z.enum(["pending","cancelled","failed","paid","refunded"]),
})

export interface PaymentProvider {
  readonly mode:Order["mode"]
  // Read authoritative current state. Never accept a browser's payment assertion.
  lookup(orderId:string):Promise<z.infer<typeof snapshot>>
}

export function payments(store:Store, provider:PaymentProvider, configuration:z.infer<typeof prices>) {
  const catalog = prices.parse(configuration)
  return {
    reserve(credential:string, currency:Order["currency"]) {
      const value = catalog[z.enum(["PLN","EUR"]).parse(currency)]
      if (!value) throw Error("Currency unavailable")
      return store.reserveOrder(credential,{ mode:provider.mode, currency, amount:value })
    },
    async reconcile(orderId:string) {
      const id = z.uuid().parse(orderId)
      const current = snapshot.parse(await provider.lookup(id))
      if (current.id !== id || current.mode !== provider.mode) throw Error("Payment mismatch")
      if (current.status !== "paid") return "unpaid"
      return store.recordPurchase(current,current.paymentId)
    },
  }
}

export type CheckoutAttempt = Order & {
  attemptId:string, returnUrl:string, expiresAt:number, checkoutId:string|null
}
export type CheckoutSession = {id:string,status:"open",url:string} | {id:string,status:"complete"|"expired"}
export interface CheckoutProvider {
  readonly mode:"test"|"live"
  create(attempt:CheckoutAttempt):Promise<CheckoutSession>
  retrieve(attempt:CheckoutAttempt):Promise<CheckoutSession>
}

export class CheckoutUnavailable extends Error {}

export function checkout(store:Store, provider:CheckoutProvider, configuration:z.infer<typeof prices>, origin:string) {
  const catalog = prices.parse(configuration)
  const site = new URL(origin)
  if (site.protocol!=="https:" || site.origin!==origin) throw Error("Invalid checkout origin")
  const creating = new Map<string,Promise<CheckoutSession>>()
  const unavailable = () => { throw new CheckoutUnavailable() }

  async function current(credential:string, attempt:CheckoutAttempt) {
    if (!attempt.checkoutId) {
      // Never replay an ambiguous POST beyond Stripe's idempotency retention.
      if (Date.now() >= (attempt.expiresAt+22*3600)*1000) throw new CheckoutUnavailable()
      let pending = creating.get(attempt.attemptId)
      if (!pending) {
        pending = provider.create(attempt).catch(unavailable).then(async created=>{
          await store.bindCheckout(credential,attempt.attemptId,created.id)
          return created
        }).finally(()=>creating.delete(attempt.attemptId))
        creating.set(attempt.attemptId,pending)
      }
      const {id} = await pending
      attempt = {...attempt,checkoutId:id}
    }
    // A replay of the create request can return a cached, already completed session.
    const session = await provider.retrieve(attempt).catch(unavailable)
    if (session.id!==attempt.checkoutId) throw new CheckoutUnavailable()
    return session
  }

  return async (credential:string,currency:Order["currency"]) => {
    const value = catalog[z.enum(["PLN","EUR"]).parse(currency)]
    if (!value) throw Error("Unavailable")
    const order = await store.reserveOrder(credential,{mode:provider.mode,currency,amount:value})
    let attempt = await store.checkoutAttempt(credential,order,origin)
    let session = await current(credential,attempt)
    if (session.status==="expired") {
      attempt = await store.checkoutAttempt(credential,order,origin,attempt.attemptId)
      session = await current(credential,attempt)
    }
    if (session.status!=="open") throw Error("Conflict")
    await store.bindCheckout(credential,attempt.attemptId,session.id)
    return {url:session.url}
  }
}
