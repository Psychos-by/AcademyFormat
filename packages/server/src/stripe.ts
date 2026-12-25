import { createHmac, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import type { CheckoutAttempt, CheckoutProvider, CheckoutSession } from "./payments.ts"

const endpoint = "https://api.stripe.com/v1/checkout/sessions"
const checkoutId = z.string().regex(/^cs_test_[a-zA-Z0-9]+$/).max(255)

// Filter Stripe's dynamic selection. Card includes eligible Apple Pay and Google Pay wallets.
const methods = {
  PLN:["card","blik","p24"],
  EUR:["card","p24","ideal","wero","bancontact","mb_way"],
}

function parameters(attempt:CheckoutAttempt) {
  const body = new URLSearchParams({
    mode:"payment",ui_mode:"hosted_page",client_reference_id:attempt.id,
    "metadata[attempt_id]":attempt.attemptId,
    success_url:attempt.returnUrl,cancel_url:attempt.returnUrl,
    expires_at:String(attempt.expiresAt),
    "adaptive_pricing[enabled]":"false",
    "line_items[0][quantity]":"1",
    "line_items[0][price_data][product_data][name]":"Format My Work – one manuscript",
    "line_items[0][price_data][currency]":attempt.currency.toLowerCase(),
    "line_items[0][price_data][unit_amount]":String(attempt.amount),
  })
  for (const method of methods[attempt.currency]) body.append("allowed_payment_method_types[]",method)
  return body
}

type Attempt = Omit<CheckoutAttempt,"returnUrl">

function sessionFields(attempt:Attempt) {
  return z.object({
    id:checkoutId,object:z.literal("checkout.session"),livemode:z.literal(false),
    mode:z.literal("payment"),ui_mode:z.literal("hosted_page"),
    client_reference_id:z.literal(attempt.id),metadata:z.object({attempt_id:z.literal(attempt.attemptId)}),
    amount_total:z.literal(attempt.amount),currency:z.literal(attempt.currency.toLowerCase()),
    expires_at:z.literal(attempt.expiresAt),
    status:z.enum(["open","complete","expired"]),payment_status:z.enum(["unpaid","paid"]),
  })
}

function readSession(attempt:CheckoutAttempt, raw:unknown):CheckoutSession {
  const {id,status,url,payment_status} = sessionFields(attempt).extend({
    success_url:z.literal(attempt.returnUrl),cancel_url:z.literal(attempt.returnUrl),url:z.string().nullable(),
  }).parse(raw)
  if (attempt.checkoutId !== null && id !== attempt.checkoutId) throw Error("Session mismatch")
  if (status==="complete") return {id,status}
  if (payment_status!=="unpaid") throw Error("Unexpected payment")
  if (status==="expired") return {id,status}
  if (!url || !url.startsWith("https://checkout.stripe.com/") || new URL(url).pathname!=="/c/pay/"+id)
    throw Error("Invalid checkout URL")
  return {id,status,url}
}

type StripeRequest = {action:"create",attempt:CheckoutAttempt} | {action:"retrieve"|"settle",attempt:Attempt}

function stripeRequest(secret:string, transport:typeof fetch) {
  if (!/^sk_test_[a-zA-Z0-9]+$/.test(secret)) throw Error("Stripe test key required")
  return async function<T>({action,attempt}:StripeRequest, read:(raw:unknown)=>T) {
    try {
      const create = action==="create"
      const query = action==="settle" ? "?expand[]=payment_intent.latest_charge" : ""
      if (attempt.mode!=="test" || create!==(attempt.checkoutId===null)) throw Error("Invalid attempt")
      const headers = new Headers({Authorization:"Bearer "+secret,"Stripe-Version":"2026-12-16.endive"})
      if (create) headers.set("Idempotency-Key",attempt.attemptId)
      const response = await transport(create ? endpoint : endpoint+"/"+checkoutId.parse(attempt.checkoutId)+query,{
        headers,signal:AbortSignal.timeout(10_000),redirect:"error",
        ...(create ? {method:"POST",body:parameters(attempt)} : {method:"GET"}),
      })
      if (!response.ok) throw Error("Request failed")
      return read(await response.json())
    } catch {
      // Neither provider diagnostics nor response contents belong in application logs.
      throw Error("Checkout unavailable")
    }
  }
}

export function stripeCheckout(secret:string, transport:typeof fetch=fetch):CheckoutProvider {
  const request = stripeRequest(secret,transport)
  return {
    mode:"test",
    create:attempt=>request({action:"create",attempt},raw=>readSession(attempt,raw)),
    retrieve:attempt=>request({action:"retrieve",attempt},raw=>readSession(attempt,raw)),
  }
}

const paymentId = z.string().regex(/^pi_[a-zA-Z0-9_]+$/).max(255)
type Settlement = {status:"open"|"expired"|"pending"|"failed"} | {status:"paid"|"refunded",paymentId:string}

function readSettlement(attempt:Attempt, raw:unknown):Settlement {
  // Deleted manuscripts have no bookmark. Only the durable order and attempt bind payment.
  const session = sessionFields(attempt).extend({payment_intent:z.unknown().optional()}).parse(raw)
  if (session.id!==attempt.checkoutId) throw Error("Session mismatch")
  if (session.status!=="complete") {
    if (session.payment_status!=="unpaid") throw Error("Unexpected payment")
    return {status:session.status}
  }
  if (session.payment_status==="unpaid" && session.payment_intent==null) return {status:"pending"}
  const price = {livemode:z.literal(false),amount:z.literal(attempt.amount),currency:z.literal(attempt.currency.toLowerCase())}
  const intent = z.object({
    ...price,id:paymentId,object:z.literal("payment_intent"),status:z.string(),
    amount_received:z.int().nonnegative(),latest_charge:z.unknown(),
  }).parse(session.payment_intent)
  if (session.payment_status==="unpaid") {
    if (intent.amount_received!==0 || intent.status==="succeeded") throw Error("Unexpected payment")
    return {status:["requires_payment_method","canceled"].includes(intent.status)?"failed":"pending"}
  }
  if (intent.status!=="succeeded" || intent.amount_received!==attempt.amount) throw Error("Incomplete payment")
  const charge = z.object({
    ...price,id:z.string().regex(/^ch_[a-zA-Z0-9_]+$/),object:z.literal("charge"),
    payment_intent:z.literal(intent.id),paid:z.literal(true),captured:z.literal(true),
    status:z.literal("succeeded"),amount_captured:z.literal(attempt.amount),
    amount_refunded:z.int().min(0).max(attempt.amount),refunded:z.boolean(),
  }).parse(intent.latest_charge)
  if (charge.refunded!==(charge.amount_refunded===attempt.amount)) throw Error("Inconsistent refund")
  return {status:charge.refunded?"refunded":"paid",paymentId:intent.id}
}

export function stripeSettlement(secret:string, transport:typeof fetch=fetch) {
  const request = stripeRequest(secret,transport)
  return (attempt:Attempt & {checkoutId:string})=>
    request({action:"settle",attempt},raw=>readSettlement(attempt,raw))
}

const checkoutEvents = new Set([
  "checkout.session.completed","checkout.session.expired",
  "checkout.session.async_payment_failed","checkout.session.async_payment_succeeded",
])

export function verifyEvent(body:Buffer, signature:string, secret:string) {
  try {
    if (!/^whsec_[a-zA-Z0-9_]+$/.test(secret) || !Buffer.isBuffer(body)) throw Error()
    const fields = signature.split(",").map(field=>field.trim())
    const timestamps = fields.filter(field=>field.startsWith("t="))
    const time = timestamps[0]?.slice(2)
    if (timestamps.length!==1 || !time || !/^\d+$/.test(time) ||
        Math.abs(Math.floor(Date.now()/1000)-Number(time))>300) throw Error()
    const expected = createHmac("sha256",secret).update(time+".").update(body).digest()
    // Rotation may include several v1 signatures. Ignore other versions and debug metadata.
    if (!fields.some(field=>/^v1=[a-fA-F0-9]{64}$/.test(field) &&
      timingSafeEqual(expected,Buffer.from(field.slice(3),"hex")))) throw Error()

    const {id:eventId,type,data} = z.object({
      id:z.string().regex(/^evt_[a-zA-Z0-9_]+$/).max(255),type:z.string(),
      object:z.literal("event"),livemode:z.literal(false),data:z.object({object:z.unknown()}),
    }).parse(JSON.parse(body.toString("utf8")))
    // Even authenticated event data supplies only lookup keys, never payment state.
    if (type==="charge.refunded") {
      const charge = z.object({object:z.literal("charge"),payment_intent:paymentId.nullable()}).parse(data.object)
      if (charge.payment_intent) return {eventId,chargePaymentId:charge.payment_intent}
    }
    if (checkoutEvents.has(type)) {
      const session = z.object({
        object:z.literal("checkout.session"),id:checkoutId,metadata:z.object({attempt_id:z.uuid()}),
      }).parse(data.object)
      return {eventId,attemptId:session.metadata.attempt_id,checkoutId:session.id}
    }
  } catch {
    throw Error("Invalid Stripe event")
  }
}
