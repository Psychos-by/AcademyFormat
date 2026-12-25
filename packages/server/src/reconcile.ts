import { Store } from "@academy/persistence"
import { resolve } from "node:path"
import { z } from "zod"
import { checkoutConfig } from "./checkoutConfig.ts"
import { settlement } from "./settlement.ts"

// Operator-only. No network listener and no action that creates or refunds money.
async function main() {
  const stripe = checkoutConfig(process.env)
  if (!stripe || !process.env.DATABASE_URL) throw Error()
  const [, ,attempt,checkoutId,...extra] = process.argv
  if (extra.length) throw Error()
  const attemptId = z.uuid().parse(attempt)
  const store = new Store({connectionString:process.env.DATABASE_URL},resolve("private/artifacts"),stripe.provider.mode)
  try {
    await settlement(store,stripe.lookup,stripe.secret,stripe.prices).reconcile({attemptId},checkoutId)
    const result = await store.paymentAttempt({attemptId})
    console.log("Order",result?.state,"Attempt",result?.outcome)
  } finally { await store.close() }
}

main().catch(()=>{
  console.error("Could not reconcile. Check sandbox configuration, database and attempt or Checkout Session ID.")
  process.exitCode = 1
})
