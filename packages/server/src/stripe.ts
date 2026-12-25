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

function readSession(attempt:CheckoutAttempt, raw:unknown):CheckoutSession {
  const {id,status,url,payment_status} = z.object({
    id:checkoutId,object:z.literal("checkout.session"),livemode:z.literal(false),
    mode:z.literal("payment"),ui_mode:z.literal("hosted_page"),
    client_reference_id:z.literal(attempt.id),metadata:z.object({attempt_id:z.literal(attempt.attemptId)}),
    amount_total:z.literal(attempt.amount),currency:z.literal(attempt.currency.toLowerCase()),
    expires_at:z.literal(attempt.expiresAt),success_url:z.literal(attempt.returnUrl),cancel_url:z.literal(attempt.returnUrl),
    status:z.enum(["open","complete","expired"]),payment_status:z.enum(["unpaid","paid"]),
    url:z.string().nullable(),
  }).parse(raw)
  if (attempt.checkoutId !== null && id !== attempt.checkoutId) throw Error("Session mismatch")
  if (status==="complete") return {id,status}
  if (payment_status!=="unpaid") throw Error("Unexpected payment")
  if (status==="expired") return {id,status}
  if (!url || !url.startsWith("https://checkout.stripe.com/") || new URL(url).pathname!=="/c/pay/"+id)
    throw Error("Invalid checkout URL")
  return {id,status,url}
}

export function stripeCheckout(secret:string, transport:typeof fetch=fetch):CheckoutProvider {
  if (!/^sk_test_[a-zA-Z0-9]+$/.test(secret)) throw Error("Stripe test key required")
  async function request(attempt:CheckoutAttempt, create:boolean) {
    try {
      if (attempt.mode!=="test" || create!==(attempt.checkoutId===null)) throw Error("Invalid attempt")
      const headers = new Headers({Authorization:"Bearer "+secret,"Stripe-Version":"2026-12-16.endive"})
      if (create) headers.set("Idempotency-Key",attempt.attemptId)
      const response = await transport(create ? endpoint : endpoint+"/"+checkoutId.parse(attempt.checkoutId),{
        headers,signal:AbortSignal.timeout(10_000),redirect:"error",
        ...(create ? {method:"POST",body:parameters(attempt)} : {method:"GET"}),
      })
      if (!response.ok) throw Error("Request failed")
      return readSession(attempt,await response.json())
    } catch {
      // Neither provider diagnostics nor response contents belong in application logs.
      throw Error("Checkout unavailable")
    }
  }
  return {
    mode:"test",
    create:attempt=>request(attempt,true),
    retrieve:attempt=>request(attempt,false),
  }
}
