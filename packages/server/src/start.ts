import { settlement } from "./settlement.ts"
import { checkoutConfig } from "./checkoutConfig.ts"
import { checkout } from "./payments.ts"
import { policyFor } from "./pricing.ts"
import { resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { offlineProvider, openAIProvider } from "@academy/intelligence"
import { Store } from "@academy/persistence"
import { createApi, workOnce } from "./index.ts"

async function start() {
  const mode = process.env.ACADEMY_PROVIDER ?? "offline"
  if (mode !== "offline" && mode !== "openai") throw Error("Invalid provider")
  const provider = mode === "offline" ? offlineProvider() : openAIProvider({
    apiKey:process.env.OPENAI_API_KEY ?? "",model:process.env.OPENAI_MODEL ?? "",
  })
  const policy = policyFor(mode==="openai"?process.env.OPENAI_MODEL:undefined,process.env)
  const stripe = checkoutConfig(process.env)
  const store = new Store(process.env.DATABASE_URL ? {connectionString:process.env.DATABASE_URL}
    : {host:"/tmp",database:"academyformat"},resolve("private/artifacts"),stripe?.provider.mode)
  const app = createApi(store,mode,process.env.ACADEMY_USAGE_KEY,
    stripe && checkout(store,stripe.provider,stripe.prices,stripe.origin),
    stripe && settlement(store,stripe.lookup,stripe.secret,stripe.prices,stripe.supportEmail))
  let stopping = false
  const stop = () => { stopping = true }
  process.once("SIGINT",stop)
  process.once("SIGTERM",stop)
  try {
    await store.migrate()
    const address = await app.listen({host:"127.0.0.1",port:Number(process.env.PORT ?? 3000)})
    console.log("Format My Work API",address,mode)
    let cleanupAt = 0
    while (!stopping) {
      try {
        if (Date.now() >= cleanupAt) {
          await store.cleanup()
          cleanupAt = Date.now()+60_000
        }
        if (!await workOnce(store,provider,undefined,policy)) await sleep(500)
      } catch {
        console.error("Worker unavailable. Retrying.")
        await sleep(2000)
      }
    }
  } finally {
    await app.close()
    await store.close()
  }
}
start().catch(()=>{
  console.error("Cannot start Format My Work. Check PostgreSQL, port, usage key, pricing, checkout and provider configuration.")
  process.exitCode = 1
})
