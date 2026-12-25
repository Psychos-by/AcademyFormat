import type { Order, Store } from "@academy/persistence"
import { CheckoutUnavailable } from "./payments.ts"
import { verifyEvent } from "./stripe.ts"

type Lookup = (attempt:Order & {attemptId:string,checkoutId:string,expiresAt:number}) =>
  Promise<Parameters<Store["settle"]>[1]>

export function settlement(store:Store,lookup:Lookup,secret:string,
  prices:Partial<Record<Order["currency"],number|undefined>>,supportEmail?:string) {
  async function reconcile(filter:Parameters<Store["paymentAttempt"]>[0],id?:string,eventId?:string) {
    const attempt = await store.paymentAttempt(filter)
    const checkoutId = id ?? attempt?.checkoutId
    if (!attempt?.attemptId || !checkoutId || (attempt.checkoutId && attempt.checkoutId!==checkoutId))
      throw new CheckoutUnavailable()
    const bound = {...attempt,attemptId:attempt.attemptId,checkoutId}
    const result = await lookup(bound).catch(()=>{throw new CheckoutUnavailable()})
    await store.settle(bound,result,eventId)
  }

  return {
    prices,supportEmail,
    reconcile,
    async webhook(body:Buffer,signature:string) {
      let event
      try { event = verifyEvent(body,signature,secret) }
      catch { return false }
      if (event) {
        if ("chargePaymentId" in event)
          await reconcile({paymentId:event.chargePaymentId},undefined,event.eventId)
        else await reconcile({attemptId:event.attemptId},event.checkoutId,event.eventId)
      }
      return true
    },
    async status(credential:string) {
      let attempt = await store.paymentAttempt({credential})
      if (attempt?.attemptId && attempt.checkoutId && attempt.state!=="refunded" && attempt.outcome!=="failed" && attempt.outcome!=="expired") {
        await reconcile({attemptId:attempt.attemptId})
        attempt = await store.paymentAttempt({credential})
      }
      const session = await store.status(credential)
      const status = session.paid ? "paid" : attempt?.state==="refunded" ? "refunded"
        : attempt?.outcome ?? (attempt?.attemptId ? "open" : "locked")
      return {status,prices:attempt ? {[attempt.currency]:attempt.amount} : prices}
    },
  }
}
