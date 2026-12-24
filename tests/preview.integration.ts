import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import { openManuscript } from "@academy/docx"
import { PDFDocument } from "pdf-lib"
import { Operation } from "@academy/core"
import { prepareRevision, publishRevision } from "@academy/preview"
import { profile } from "../packages/preview/src/convert.ts"
import { tableExample } from "./table-example.ts"
import { fixture } from "./fixtures/docx.ts"

const dir = "artifacts/preview"
const hash = (data: Uint8Array) => createHash("sha256").update(data).digest("hex")
const jobs = async () => (await readdir("/private/tmp")).filter(n => n.startsWith("academy-render-")).sort()
async function save(name:string, result:Awaited<ReturnType<typeof prepareRevision>>) {
  assert.equal(hash(result.document),result.documentHash)
  assert.equal(hash(result.preview),result.previewHash)
  assert.ok(result.pages >= 1)
  await mkdir(dir,{recursive:true})
  await writeFile(dir+"/"+name+".pdf",result.preview)
  console.log(name,result.pages,result.fonts,result.missingFonts)
}

test("sandbox denies IP connections and other jobs' file data",async t => {
  const job = await mkdtemp("/private/tmp/academy-test-")
  const other = await mkdtemp("/private/tmp/academy-test-")
  t.after(async () => {
    for (const path of [job,other]) await rm(path,{recursive:true,force:true})
  })
  const run = (...args:string[]) => spawnSync("/usr/bin/sandbox-exec",
    ["-D","JOB="+job,"-f",profile,...args],{cwd:job,timeout:3000,encoding:"utf8",env:{LANG:"C"}})
  await writeFile(other+"/private","synthetic")
  assert.equal(run("/usr/bin/touch",job+"/local").status,0)
  assert.equal(run("/bin/cat",other+"/private").status,1)
  assert.equal(run("/usr/bin/touch",other+"/blocked").status,1)
  const server = createServer(socket => socket.end())
  await new Promise<void>((resolve,reject) => server.on("error",reject).listen(0,"127.0.0.1",resolve))
  t.after(() => { server.close() })
  const address = server.address()
  assert.ok(address && typeof address !== "string")
  const args = ["-vz","127.0.0.1",String(address.port)]
  assert.equal(spawnSync("/usr/bin/nc",args,{timeout:3000}).status,0)
  const blocked = run("/usr/bin/nc",...args)
  assert.notEqual(blocked.status,0)
  assert.match(blocked.stderr,/not permitted|denied/i)
})

test("T03 actual table modes, candidate hashes and private profiles",async () => {
  const initial = await jobs()
  const {input,manuscript,ops,output} = await tableExample()
  const [original,formatted] = await Promise.all([
    prepareRevision(manuscript,input),prepareRevision(manuscript,output,ops),
  ])
  assert.deepEqual(original.document,input)
  assert.deepEqual(formatted.document,output)
  assert.ok(formatted.requestedFonts.includes("Arial"))
  assert.ok(formatted.fonts.length)
  assert.equal(formatted.missingFonts.includes("Arial"),!formatted.fonts.some(font=>/^Arial(?:MT)?$/i.test(font)))
  await save("original",original)
  await save("minimal",formatted)
  for (const mode of ["grid","none"]) {
    const changed = ops.map(op => op.rule.feature !== "tableBorders" ? op : Operation.parse({
      ...op,rule:{...op.rule,value:Object.fromEntries(Object.keys(op.rule.value)
        .map(edge => [edge,mode === "grid" ? "single" : "none"]))},
    }))
    await save(mode,await prepareRevision(manuscript,await manuscript.revise(changed),changed))
  }
  assert.deepEqual(await jobs(),initial)
})

test("T04 preserve non-editable merged and nested table",async () => {
  const input = fixture("C")
  const m = await openManuscript(input)
  assert.equal(m.warnings.length,2)
  const result = await prepareRevision(m,await m.revise([]))
  assert.deepEqual(result.document,input)
  await save("complex",result)
})

test("T08 timed-out converter cannot publish or leave job files",async () => {
  const before = await jobs()
  const input = fixture("A")
  const m = await openManuscript(input)
  let calls = 0
  await assert.rejects(publishRevision({async publish(){calls++}},"test",m,input,[],1),/timeout/)
  assert.equal(calls,0)
  assert.deepEqual(await jobs(),before)
})

test("T02 isolated title section, body and chapter start",async () => {
  const {layoutExample} = await import("./fixtures/layout.ts")
  const {input,manuscript,output,ops} = await layoutExample()
  const original = await prepareRevision(manuscript,input)
  const formatted = await prepareRevision(manuscript,output,ops)
  await save("layout-original",original)
  await save("layout-formatted",formatted)
  await writeFile(dir+"/layout-formatted.docx",formatted.document)
  assert.equal(original.pages,2)
  assert.equal(formatted.pages,3)
  for (const page of (await PDFDocument.load(formatted.preview)).getPages()) {
    const {width,height} = page.getSize()
    assert.deepEqual([width,height].map(points=>Math.round(points*25.4/72)),[210,297])
  }
})

test("P19 T05 repaginate cached TOC across three heading levels using actual PDF destinations",async()=>{
  const {previewToc} = await import("./fixtures/previewToc.ts")
  const {manuscript,ops,output} = await previewToc()
  const formatted = await prepareRevision(manuscript,output,ops)
  assert.equal(formatted.pages,3)
  assert.notEqual(formatted.documentHash,hash(output))
  const toc = await manuscript.toc(formatted.document,ops)
  assert.deepEqual(toc?.entries.map(e=>[e.text,e.level,e.page]),[
    ["Streszczenie",1,2],["Wstęp",1,3],["1. Metoda",2,3],["1.1. Dane",3,3],["Bibliografia",1,3],
  ])
  await save("toc",formatted)
  await writeFile(dir+"/toc.docx",formatted.document)
})
