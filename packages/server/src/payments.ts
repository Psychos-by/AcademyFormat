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
