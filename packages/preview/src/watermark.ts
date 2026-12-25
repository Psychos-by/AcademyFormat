import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import { RenderError } from "./convert.ts"

const maxBytes = 64 * 1024 * 1024
const path = (relative:string) => fileURLToPath(new URL(relative,import.meta.url))

// Keep native raster allocations and CPU off the API and lease-renewal thread.
// Only the verified PDF enters stdin. Never inherit provider credentials or log output.
export async function watermarkPreview(pdf:Uint8Array):Promise<Uint8Array> {
  if (!pdf.length || pdf.length>maxBytes) throw new RenderError("invalid PDF")
  return new Promise((resolve,reject) => {
    const child = spawn(process.execPath,[
      "--permission","--allow-addons","--max-old-space-size=384",
      ...["../","../../../node_modules/"].map(dir=>"--allow-fs-read="+path(dir)),
      path("./raster.ts"),
    ],{cwd:path("../"),env:{},stdio:["pipe","pipe","ignore"]})
    const chunks:Buffer[] = []
    let size = 0
    const timeout = setTimeout(()=>child.kill("SIGKILL"),120_000)
    child.stdout.on("data",(chunk:Buffer)=>{
      size += chunk.length
      if (size>maxBytes) child.kill("SIGKILL")
      else chunks.push(chunk)
    })
    child.stdin.on("error",()=>child.kill("SIGKILL"))
    child.stdout.on("error",()=>child.kill("SIGKILL"))
    child.once("error",()=>reject(new RenderError("unavailable")))
    child.once("close",code=>{
      clearTimeout(timeout)
      if (code!==0 || !size || size>maxBytes) return reject(new RenderError("invalid PDF"))
      const bytes = Buffer.concat(chunks,size)
      if (bytes.subarray(0,5).toString()!=="%PDF-" || !/%%EOF\s*$/.test(bytes.subarray(-128).toString()))
        return reject(new RenderError("invalid PDF"))
      resolve(bytes)
    })
    child.stdin.end(pdf)
  })
}
