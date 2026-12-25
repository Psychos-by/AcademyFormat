import { payments, type PaymentProvider } from "../../packages/server/src/payments.ts"
import type { Order, Store } from "@academy/persistence"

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

export async function unlock(store:Store, credential:string) {
  const mock = new MockPaymentProvider()
  const service = payments(store,mock,{ PLN:1234 })
  const order = await service.reserve(credential,"PLN")
  mock.set(order)
  if (await service.reconcile(order.id)!=="paid") throw Error("Mock payment failed")
}
