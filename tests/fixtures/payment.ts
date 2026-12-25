import type { PaymentProvider } from "../../packages/server/src/payments.ts"
import type { Order } from "@academy/persistence"

type Snapshot = Awaited<ReturnType<PaymentProvider["lookup"]>>

export class MockPaymentProvider implements PaymentProvider {
  readonly mode = "mock"
  readonly #payments = new Map<string,Snapshot>()

  set(order:Order, overrides:Partial<Snapshot> = {}) {
    this.#payments.set(order.id,{ ...order, paymentId:"mock_"+order.id, status:"paid", ...overrides })
  }

  async lookup(id:string) {
    const current = this.#payments.get(id)
    if (!current) throw Error("Unknown payment")
    return current
  }
}
