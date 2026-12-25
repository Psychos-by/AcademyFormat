import type { settlement } from "./settlement.ts"
import { timingSafeEqual } from "node:crypto"
import Fastify, { type FastifyRequest } from "fastify"
import { z } from "zod"
import { openManuscript } from "@academy/docx"
import { ProfileId } from "@academy/instructions/catalog"
import { extractGuides } from "@academy/instructions"
import { CheckoutUnavailable, type checkout } from "./payments.ts"
import type { Store } from "@academy/persistence"

const id = z.uuid()
const notes = z.string().trim().min(1).max(100_000)
const submission = z.union([
  z.strictObject({requestId:id,guides:id.array().max(20).default([]),notes:notes.optional(),preset:ProfileId.optional()}),
  z.strictObject({requestId:id,currentId:id,notes}),
])

class BadInput extends Error {}
function token(request:FastifyRequest) {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization ?? "")
  if (!match) throw Error("Unavailable")
  return match[1]!
}
const revisionId = (request:FastifyRequest) => z.object({id}).parse(request.params).id
const MiB = 1024*1024

export function createApi(store:Store, provider:"offline"|"openai" = "offline",usageKey?:string,
  startCheckout?:ReturnType<typeof checkout>, payment?:ReturnType<typeof settlement>) {
  if (usageKey!==undefined && !/^[a-zA-Z0-9_-]{32,128}$/.test(usageKey)) throw Error("Invalid usage key")
  const usageRoute = "/api/admin/usage"
  const app = Fastify({logger:false,bodyLimit:2*MiB,requestTimeout:60_000})
  app.addContentTypeParser("application/octet-stream",{parseAs:"buffer"},(_req,body,done)=>done(null,body))
  const bookmark = "/api/bookmarks/:id"
  app.addHook("onRequest",async (req,reply) => {
    reply.header("Cache-Control","private, no-store").header("X-Content-Type-Options","nosniff")
    if (req.routeOptions.url==="/api/prices" || req.routeOptions.url==="/api/stripe/webhook") return
    if (req.routeOptions.url === usageRoute) {
      const provided = Buffer.from(req.headers.authorization ?? "")
      const expected = Buffer.from("Bearer "+usageKey)
      if (!usageKey || provided.length!==expected.length || !timingSafeEqual(provided,expected))
        throw Error("Unavailable")
      return
    }
    if (req.routeOptions.url === bookmark) {
      const key = "resume_"+revisionId(req)+"="
      const cookie = req.headers.cookie?.split(/; */).find(item=>item.startsWith(key))
      if (!cookie || req.headers["x-resume"] !== "1") throw Error("Unavailable")
      req.headers.authorization = "Bearer "+cookie.slice(key.length)
    }
    if (req.routeOptions.url !== "/api/sessions") await store.authorize(token(req))
  })
  app.setErrorHandler((err,_,reply)=>{
    if (err instanceof Error && err.message==="Conflict") return reply.code(409).send({error:"Stale or conflicting request"})
    if (err instanceof Error && err.message==="Correction limit")
      return reply.code(409).send({error:"All 10 corrections have been used."})
    if (err instanceof CheckoutUnavailable) return reply.code(503).send({error:"Checkout unavailable"})
    if (err instanceof BadInput) return reply.code(400).send({error:err.message})
    if (err instanceof Error && err.message === "Unavailable") return reply.code(404).send({error:"Unavailable"})
    if (err instanceof Error && err.message === "Guide limit") return reply.code(400).send({error:"Guide limit"})
    if (err instanceof Error && "code" in err && err.code === "23505")
      return reply.code(409).send({error:"Already uploaded"})
    if (err instanceof z.ZodError) return reply.code(400).send({error:"Invalid request"})
    const status = err instanceof Error && "statusCode" in err ? err.statusCode : undefined
    if (status === 413 || status === 415 || status === 400)
      return reply.code(status).send({error:status === 413 ? "File too large":"Invalid request"})
    return reply.code(500).send({error:"Request failed"})
  })
  if (usageKey) app.post(usageRoute,{bodyLimit:512},async req=>{
    const {jobId} = z.strictObject({jobId:id.optional()}).parse(req.body)
    return store.usageReport(jobId)
  })
  app.get("/api/prices",async ()=>({prices:payment?.prices ?? {},supportEmail:payment?.supportEmail}))
  if (payment) {
    app.post("/api/payment",async req=>payment.status(token(req)))
    app.register(async webhook=>{
      webhook.removeContentTypeParser("application/json")
      webhook.addContentTypeParser("application/json",{parseAs:"buffer"},(_req,body,done)=>done(null,body))
      webhook.post<{Body:Buffer}>("/api/stripe/webhook",{bodyLimit:256*1024},async (req,reply)=>{
        const signature = req.headers["stripe-signature"]
        if (typeof signature!=="string" || !await payment.webhook(req.body,signature))
          return reply.code(400).send({error:"Invalid event"})
        return {received:true}
      })
    })
  }
  if (startCheckout) app.post("/api/checkout",{bodyLimit:512},async req=>{
    const {currency} = z.strictObject({currency:z.enum(["PLN","EUR"])}).parse(req.body)
    return startCheckout(token(req),currency)
  })
  app.post("/api/sessions",async (_,reply)=>reply.code(201).send({
    token:await store.createSession(),expiresInHours:336,provider,
  }))
  app.post(bookmark,async req=>({token:token(req),provider}))
  app.delete("/api/session",async (req,reply)=>{
    await store.revoke(token(req))
    return reply.code(204).send()
  })

  // One binary per request keeps guide failures independent and filenames out of URLs.
  for (const kind of ["original","guide"] as const) {
    app.post(kind === "original" ? "/api/manuscript" : "/api/guides",
      {bodyLimit:(kind === "original" ? 25 : 10)*MiB},async (req,reply)=>{
        if (!Buffer.isBuffer(req.body)) throw new BadInput("Binary upload required")
        let name:string
        try { name = decodeURIComponent(String(req.headers["x-filename"] ?? "")) }
        catch { throw new BadInput("Invalid filename") }
        if (!name.trim() || name.length>255 || /[\\/\p{Cc}]/u.test(name)) throw new BadInput("Invalid filename")
        let info:Record<string,unknown>
        if (kind === "original") {
          if (!/\.docx$/i.test(name)) throw new BadInput("DOCX required")
          const doc = await openManuscript(req.body).catch(()=>{throw new BadInput("Invalid or unsupported DOCX")})
          if (doc.blocks.length > 20_000) throw new BadInput("Manuscript too large")
          info = {documentId:doc.documentId,warnings:doc.warnings}
        } else {
          const [guide] = await extractGuides([{filename:name,bytes:req.body,sourceId:"upload"}])
          if (!guide?.ok) throw new BadInput(guide?.error ?? "Invalid guide")
          info = {warnings:guide.warnings,blocks:guide.blocks.length}
        }
        const fileId = await store.upload(token(req),kind,req.body,name)
        return reply.code(201).send({id:fileId,filename:name,...info})
      })
  }

  app.post("/api/revisions",async (req,reply)=>{
    const input = submission.parse(req.body)
    const owner = token(req)
    const parent = "currentId" in input ? input.currentId : undefined
    const guides = "guides" in input ? input.guides : []
    const preset = "preset" in input ? input.preset : undefined
    if (!guides.length && !input.notes && !preset) throw new BadInput("Requirements needed")
    if (new Set(guides).size !== guides.length) throw new BadInput("Duplicate input")
    const filenames = await store.guideNames(owner,guides)
    const job = await store.enqueue(owner,{
      schemaVersion:1,analysisVersion:"analysis-v4",roles:[],rules:[],operations:[],guides,
      request:{preset,notes:input.notes ?? "",filenames},
    },parent,input.requestId)
    if (!parent) {
      const secure = req.protocol==="https" || req.headers["x-forwarded-proto"]==="https"
      reply.header("Set-Cookie",`resume_${job}=${owner}; Path=/api/bookmarks/${job}; HttpOnly; SameSite=Strict; Max-Age=1209600${secure?"; Secure":""}`)
    }
    return reply.code(202).send({id:job})
  })
  app.get("/api/session",async req=>store.status(token(req)))
  app.post("/api/undo",async req=>{
    const input = z.strictObject({currentId:id,confirmed:z.literal(true)}).parse(req.body)
    return store.undo(token(req),input.currentId)
  })
  const route = "/api/revisions/:id"
  app.get(route,async req=>store.revision(token(req),revisionId(req)))
  app.post(route+"/retry",async (req,reply)=>{
    const key = revisionId(req)
    await store.retry(token(req),key)
    return reply.code(202).send({id:key})
  })
  for (const kind of ["document","pdf","preview","originalPreview"] as const) {
    const suffix = {document:"download",pdf:"download-pdf",preview:"preview",originalPreview:"original-preview"}[kind]
    app.get(route+"/"+suffix,async (req,reply)=>{
      const {bytes,filename,version} = await store.downloadFile(token(req),revisionId(req),kind)
      reply.type(kind==="document" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf")
      if (kind==="document" || kind==="pdf") {
        const suffix = "_formatMyWork_rev"+version+(kind==="document"?".docx":".pdf")
        const name = (filename ?? "document.docx").replace(/\.docx$/i,suffix)
        const encoded = encodeURIComponent(name).replace(/['()*]/g,c=>"%"+c.charCodeAt(0).toString(16))
        reply.header("Content-Disposition",`attachment; filename="document${suffix}"; filename*=UTF-8''${encoded}`)
      }
      return reply.send(bytes)
    })
  }
  return app
}
