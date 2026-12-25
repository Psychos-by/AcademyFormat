import { setTimeout as sleep } from "node:timers/promises"
import type { AnalysisProvider } from "@academy/intelligence"
import { Store } from "@academy/persistence"
import { createApi, workOnce } from "@academy/server"
import { temporaryPostgres } from "./postgres.ts"

export async function localServer(provider:AnalysisProvider,usageKey?:string, paymentMode?:"mock") {
  const pg = temporaryPostgres()
  const store = new Store(pg.config, pg.root, paymentMode)
  const app = createApi(store,"offline",usageKey)
  let stopping = false
  let worker:Promise<void> | undefined
  async function run() {
    let cleanupAt = 0
    while (!stopping) {
      if (Date.now() >= cleanupAt) {
        await store.cleanup()
        cleanupAt = Date.now()+60_000
      }
      if (!await workOnce(store,provider)) await sleep(100)
    }
  }
  async function close() {
    stopping = true
    try {
      await app.close()
      await worker
    } finally {
      await store.close()
      pg.stop()
    }
  }
  try {
    await store.migrate()
    const base = await app.listen({host:"127.0.0.1",port:0})
    worker = run()
    return {base,close,store}
  } catch (error) {
    await close()
    throw error
  }
}
