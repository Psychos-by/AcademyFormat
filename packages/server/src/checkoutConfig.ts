import { z } from "zod"
import { stripeCheckout,stripeSettlement } from "./stripe.ts"

const minorUnits = z.string().regex(/^[1-9]\d{0,7}$/).transform(Number).optional()

export function checkoutConfig(env:NodeJS.ProcessEnv) {
  const {ACADEMY_STRIPE_TEST_KEY:key,ACADEMY_CHECKOUT_ORIGIN:origin,
    ACADEMY_PRICE_PLN:pln,ACADEMY_PRICE_EUR:eur} = env
  const secret = env.ACADEMY_STRIPE_WEBHOOK_SECRET
  if ([key,secret,origin,pln,eur].every(value=>value===undefined)) return
  if (!secret || !/^whsec_[a-zA-Z0-9_]+$/.test(secret) || !key || !origin || (!pln && !eur)) throw Error("Incomplete Stripe configuration")
  return {
    provider:stripeCheckout(key),lookup:stripeSettlement(key),secret,origin,
    supportEmail:z.email().optional().parse(env.ACADEMY_SUPPORT_EMAIL),
    prices:{PLN:minorUnits.parse(pln),EUR:minorUnits.parse(eur)},
  }
}
