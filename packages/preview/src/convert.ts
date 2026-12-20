import { spawn } from "node:child_process"
import { constants } from "node:fs"
import { mkdtemp, open, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const binary = "/Applications/LibreOffice.app/Contents/MacOS/soffice"
export const profile = fileURLToPath(new URL("./renderer.sb",import.meta.url))
const maxBytes = 64 * 1024 * 1024

export class RenderError extends Error {
  constructor(publicCode: "unavailable"|"timeout"|"conversion"|"invalid PDF"|"cleanup") {
    super("Preview failed: " + publicCode)
  }
}

function launch(dir: string, timeoutMs: number) {
  return new Promise<void>((resolve,reject) => {
    // All paths are distinct argv entries. The fixed shell command only sets limits.
    const child = spawn("/bin/sh",[
      "-c",'ulimit -c 0 && ulimit -t 45 && ulimit -f 131072 && exec "$@"',"preview",
      "/usr/bin/sandbox-exec","-D","JOB=" + dir,"-f",profile,binary,
      "-env:UserInstallation=" + pathToFileURL(join(dir,"profile")).href,
      "--headless","--norestore","--convert-to","pdf:writer_pdf_Export","--outdir",dir,"candidate.docx",
    ],{cwd:dir, detached:true, stdio:"ignore",
      env:{FONTCONFIG_FILE:join(dir,"fonts.conf"),HOME:dir,TMPDIR:dir+"/",PATH:"/usr/bin:/bin",LANG:"en_US.UTF-8"}})
    let expired = false
    const timer = setTimeout(() => {
      expired = true
      if (child.pid) {
        try { process.kill(-child.pid,"SIGKILL") } catch { child.kill("SIGKILL") }
      }
    },timeoutMs)
    child.once("error",() => {
      clearTimeout(timer)
      reject(new RenderError("unavailable"))
    })
    child.once("close",code => {
      clearTimeout(timer)
      if (expired) reject(new RenderError("timeout"))
      else if (code !== 0) reject(new RenderError("conversion"))
      else resolve()
    })
  })
}

export async function convert(document: Uint8Array, timeoutMs: number) {
  if (process.platform !== "darwin") throw new RenderError("unavailable")
  let dir: string | undefined
  try {
    dir = await mkdtemp("/private/tmp/academy-render-")
    await writeFile(join(dir,"candidate.docx"),document,{flag:"wx",mode:0o400})
    await writeFile(join(dir,"fonts.conf"), `<fontconfig>
      <dir>/System/Library/Fonts</dir>
      <dir>/Library/Fonts</dir>
      <dir>/Applications/LibreOffice.app/Contents/Resources/fonts/truetype</dir>
      <cachedir>${dir}/font-cache</cachedir>
    </fontconfig>`,{flag:"wx",mode:0o400})
    await launch(dir,timeoutMs)
    const file = await open(join(dir,"candidate.pdf"),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
    try {
      const stat = await file.stat()
      if (!stat.isFile() || stat.nlink !== 1 || stat.size === 0 || stat.size > maxBytes)
        throw new RenderError("invalid PDF")
      const data = await file.readFile()
      if (data.length !== stat.size) throw new RenderError("invalid PDF")
      return data
    } finally { await file.close() }
  } catch (error) {
    throw error instanceof RenderError ? error : new RenderError("conversion")
  } finally {
    if (dir) {
      try { await rm(dir,{recursive:true,force:true,maxRetries:2}) }
      catch { throw new RenderError("cleanup") }
    }
  }
}
