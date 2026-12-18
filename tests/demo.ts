import { mkdirSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { once } from "node:events"
import { createServer as createVite } from "vite"
import { fixture } from "./fixtures/docx.ts"
import { scriptedProvider } from "./fixtures/provider.ts"
import { localServer } from "./fixtures/local.ts"

mkdirSync("artifacts/demo",{recursive:true})
writeFileSync("artifacts/demo/manuscript.docx",fixture("AB"))
for (const size of [12,14]) writeFileSync(`artifacts/demo/guide-${size}.txt`,`Font ${size}`)

// Handle repeated terminal and package-manager signals until PostgreSQL has stopped.
const stopped = new Promise<void>(resolve=>{
  process.on("SIGINT",()=>resolve())
  process.on("SIGTERM",()=>resolve())
})
const api = await localServer(scriptedProvider(),process.env.ACADEMY_USAGE_KEY)
try {
  const web = await createVite({root:"apps/web",server:{
    middlewareMode:true,hmr:false,proxy:{"/api/":api.base},
  }})
  const server = createServer(web.middlewares)
  try {
    server.listen(5178,"127.0.0.1")
    await once(server,"listening")
    console.log("Scripted demo at http://127.0.0.1:5178/")
    console.log("Upload the DOCX and both guides from artifacts/demo. Press Ctrl+C to stop.")
    await stopped
  } finally {
    server.close()
    await web.close()
  }
} finally { await api.close() }
