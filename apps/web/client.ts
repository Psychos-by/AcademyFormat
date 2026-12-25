import type { Report } from "./Summary.tsx"

export type Session = {token:string,provider:"offline"|"openai"}
type Revision = {id:string,state:string,attempts:number,report:Report}
type Status = {expiresAt:string,filename:string|null,jobId:string|null,currentId:string|null,changeCount:number,canUndo:boolean,paid:boolean}
export type Snapshot = {expiresAt:string,filename:string|null,current:Revision|null,job:Revision|null,count:number,canUndo:boolean,paid:boolean}

export class ApiError extends Error {
  constructor(readonly status:number, message:string) { super(message) }
}

async function request(path:string, token:string, body?:object, method=body?"POST":"GET") {
  const headers = new Headers()
  if (token) headers.set("Authorization","Bearer "+token)
  const init:RequestInit = {method,headers,cache:"no-store"}
  if (body instanceof File) {
    headers.set("Content-Type","application/octet-stream")
    headers.set("X-Filename",encodeURIComponent(body.name))
    init.body = body
  } else if (body) {
    headers.set("Content-Type","application/json")
    init.body = JSON.stringify(body)
  }
  const response = await fetch("/api/"+path,init)
  if (!response.ok) {
    const data = await response.json().catch(()=>null)
    throw new ApiError(response.status,data?.error || "The server could not process this request.")
  }
  return response
}

const key = "academy.session"
export async function connect():Promise<Session> {
  const job = new URLSearchParams(location.search).get("job")
  if (job!==null) {
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(job)) throw new ApiError(404,"Invalid bookmark")
    const response = await fetch("/api/bookmarks/"+job,{method:"POST",headers:{"X-Resume":"1"},cache:"no-store"})
    if (!response.ok) throw new ApiError(response.status,"Cannot open this bookmark.")
    return response.json()
  }
  const saved = sessionStorage.getItem(key)
  if (saved) return JSON.parse(saved)
  const session:Session = await (await request("sessions","",{})).json()
  sessionStorage.setItem(key,JSON.stringify(session))
  return session
}

export function forget() {
  sessionStorage.removeItem(key)
  history.replaceState(null,"",location.pathname)
}
export async function remove(token:string) {
  await request("session",token,undefined,"DELETE")
  forget()
}

export async function snapshot(token:string, previous:Revision|null):Promise<Snapshot> {
  const revision = async (id:string):Promise<Revision> => (await request("revisions/"+id,token)).json()
  // Publication can move the current pointer between status and revision reads.
  for (let attempt=0;attempt<3;attempt++) {
    const s:Status = await (await request("session",token)).json()
    try {
      const job = s.jobId ? await revision(s.jobId) : null
      if (job?.state==="READY") continue
      const current = s.currentId===previous?.id ? previous : s.currentId ? await revision(s.currentId) : null
      return {expiresAt:s.expiresAt,filename:s.filename,job,current,count:s.changeCount,canUndo:s.canUndo,paid:s.paid}
    } catch (e) {
      if (!(e instanceof ApiError && e.status===404)) throw e
    }
  }
  throw Error("Session changed")
}

export async function submit(token:string, input:object) {
  const body = {...input,requestId:crypto.randomUUID()}
  let response:Response
  try { response = await request("revisions",token,body) }
  catch (error) {
    if (error instanceof ApiError && error.status<500) throw error
    response = await request("revisions",token,body)
  }
  if (!("currentId" in input)) {
    const {id} = await response.json()
    history.replaceState(null,"","?job="+id)
    sessionStorage.removeItem(key)
  }
}

export const undo = (token:string,currentId:string)=>request("undo",token,{currentId,confirmed:true})
export const retry = (token:string,id:string)=>request("revisions/"+id+"/retry",token,{})
export const artifact = (token:string,id:string,kind:"preview"|"original-preview"|"download"|"download-pdf")=>
  request("revisions/"+id+"/"+kind,token)

export async function upload(token:string, file:File, manuscript:boolean):Promise<string> {
  try {
    const response = await request(manuscript?"manuscript":"guides",token,file)
    return (await response.json()).id
  } catch (e) {
    const messages:Record<string,string> = {
      "no-usable-text":"No readable text. Choose a PDF with selectable text.",
      unsupported:"Choose DOCX, PDF or TXT.",invalid:"This file is unreadable.",
      empty:"The file is empty.",limit:"The file exceeds the guide limits.",
    }
    if (!(e instanceof ApiError) || e.status===404) throw e
    throw new ApiError(e.status,file.name+" — "+(messages[e.message] ?? e.message))
  }
}

type Prices = Partial<Record<"PLN"|"EUR",number>>
export type Catalog = {prices:Prices,supportEmail?:string}
export type Payment = {prices:Prices,status:"locked"|"open"|"pending"|"expired"|"failed"|"paid"|"refunded"}

export async function catalog():Promise<Catalog> {
  return (await request("prices","")).json()
}

export async function payment(token:string):Promise<Payment> {
  return (await request("payment",token,{})).json()
}

export async function checkout(token:string,currency:string) {
  const {url} = await (await request("checkout",token,{currency})).json()
  const target = new URL(url)
  if (target.origin!=="https://checkout.stripe.com" || !target.pathname.startsWith("/c/pay/"))
    throw Error("Unexpected checkout address")
  location.assign(target.href)
}
