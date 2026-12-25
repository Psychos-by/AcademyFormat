import { z } from "zod"
import { stripeCheckout } from "./stripe.ts"

const minorUnits = z.string().regex(/^[1-9]\d{0,7}$/).transform(Number).optional()

export function checkoutConfig(env:NodeJS.ProcessEnv) {
  const {ACADEMY_STRIPE_TEST_KEY:key,ACADEMY_CHECKOUT_ORIGIN:origin,
    ACADEMY_PRICE_PLN:pln,ACADEMY_PRICE_EUR:eur} = env
  if ([key,origin,pln,eur].every(value=>value===undefined)) return
  if (!key || !origin || (!pln && !eur)) throw Error("Incomplete Stripe configuration")
  return {
    provider:stripeCheckout(key),origin,
    prices:{PLN:minorUnits.parse(pln),EUR:minorUnits.parse(eur)},
  }
}
