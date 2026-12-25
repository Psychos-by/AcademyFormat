import { expect,test } from "vitest"
import { stripeCheckout } from "../packages/server/src/stripe.ts"
import type { CheckoutAttempt } from "../packages/server/src/payments.ts"

const key = "sk_test_synthetic"
const endpoint = "https://api.stripe.com/v1/checkout/sessions"
const attempt:CheckoutAttempt = {
  id:"70a98efa-742c-41d4-8e51-a622ca54de95",attemptId:"41647e68-d0da-4a14-8f46-499ab1f117e8",
  currency:"PLN",amount:1234,mode:"test",checkoutId:null,
  returnUrl:"https://example.test/jobs/73b39a9d-c845-4b13-8581-6ba57da3a0c4",expiresAt:1900000000,
}
const id = "cs_test_synthetic"
const url = "https://checkout.stripe.com/c/pay/"+id+"#opaque"
const session = {
  id,url,object:"checkout.session",mode:"payment",ui_mode:"hosted_page",livemode:false,
  client_reference_id:attempt.id,metadata:{attempt_id:attempt.attemptId},
  success_url:attempt.returnUrl,cancel_url:attempt.returnUrl,expires_at:attempt.expiresAt,
  currency:"pln",amount_total:1234,status:"open",payment_status:"unpaid",
}
const saved = {...attempt,checkoutId:id}

for (const currency of ["PLN","EUR"] as const) {
  test("P25 hosted checkout uses a fixed "+currency+" price and filters eligible methods",async()=>{
    const requests:Request[] = []
    const provider = stripeCheckout(key,async (input,init)=>{
      requests.push(new Request(input,init))
      return Response.json({...session,currency:currency.toLowerCase()})
    })
    const order = {...attempt,currency,filename:"private.docx",token:"private"}
    const results = await Promise.all([provider.create(order),provider.create(order)])
    expect(results).toEqual([{id,url,status:"open"},{id,url,status:"open"}])
    expect(requests).toHaveLength(2)
    for (const request of requests) {
      expect(request.url).toBe(endpoint)
      expect(request.method).toBe("POST")
      expect(request.redirect).toBe("error")
      expect(request.headers.get("Authorization")).toBe("Bearer "+key)
      expect(request.headers.get("Idempotency-Key")).toBe(order.attemptId)
      expect(request.headers.get("Stripe-Version")).toBe("2026-12-16.endive")
      const body = await request.formData()
      expect(body.getAll("allowed_payment_method_types[]")).toEqual(currency==="PLN"
        ? ["card","blik","p24"] : ["card","p24","ideal","wero","bancontact","mb_way"])
      body.delete("allowed_payment_method_types[]")
      expect(Object.fromEntries(body)).toEqual({
        mode:"payment",ui_mode:"hosted_page",client_reference_id:order.id,"metadata[attempt_id]":order.attemptId,
        success_url:order.returnUrl,cancel_url:order.returnUrl,expires_at:String(order.expiresAt),
        "adaptive_pricing[enabled]":"false","line_items[0][quantity]":"1",
        "line_items[0][price_data][product_data][name]":"Format My Work – one manuscript",
        "line_items[0][price_data][currency]":currency.toLowerCase(),
        "line_items[0][price_data][unit_amount]":"1234",
      })
    }
  })
}

test("P25 reads current status without authorizing completed or pending purchases",async()=>{
  for (const [status,payment_status] of [["open","unpaid"],["expired","unpaid"],["complete","unpaid"],["complete","paid"]]) {
    const requests:Request[] = []
    const provider = stripeCheckout(key,async (input,init)=>{
      requests.push(new Request(input,init))
      return Response.json({...session,status,payment_status,url:status==="open"?url:null})
    })
    expect(await provider.retrieve(saved)).toEqual(status==="open"?{id,status,url}:{id,status})
    expect(requests[0]?.url).toBe(endpoint+"/"+id)
    expect(requests[0]?.method).toBe("GET")
    expect(requests[0]?.headers.has("Idempotency-Key")).toBe(false)
  }
})

test("P25 rejects mismatches, unsafe links, ambiguous expiry and provider failures without diagnostics",async()=>{
  for (const patch of [
    {id:"cs_test_other"},{livemode:true},{mode:"subscription"},{ui_mode:"embedded_page"},
    {amount_total:1},{currency:"eur"},{metadata:{}},{client_reference_id:"other"},
    {expires_at:0},{success_url:"https://example.org"},{cancel_url:null},
    {status:"unknown"},{status:"expired",payment_status:"paid"},{payment_status:"paid"},
    {url:null},{url:"https://checkout.stripe.com.evil.test/c/pay/"+id},
    {url:"https://checkout.stripe.com/c/pay/cs_test_other"},
  ]) {
    const provider = stripeCheckout(key,async()=>Response.json({...session,...patch}))
    await expect(provider.retrieve(saved)).rejects.toThrow(/^Checkout unavailable$/)
  }
  for (const transport of [async()=>new Response(key,{status:409}),async()=>new Response(key),async()=>{throw Error(key)}])
    await expect(stripeCheckout(key,transport).create(attempt)).rejects.toThrow(/^Checkout unavailable$/)
})

test("P25 never sends live or inconsistent requests",async()=>{
  for (const secret of ["","pk_test_synthetic","sk_live_synthetic"])
    expect(()=>stripeCheckout(secret)).toThrow(/^Stripe test key required$/)
  let calls = 0
  const provider = stripeCheckout(key,async()=>{calls++;return Response.json(session)})
  await expect(provider.create({...attempt,mode:"live"})).rejects.toThrow()
  await expect(provider.create(saved)).rejects.toThrow()
  await expect(provider.retrieve(attempt)).rejects.toThrow()
  await expect(provider.retrieve({...saved,checkoutId:"../other"})).rejects.toThrow()
  expect(calls).toBe(0)
})
