import { expect,test } from "vitest"
import { checkoutConfig } from "../packages/server/src/checkoutConfig.ts"

test("P25 requires explicit sandbox credentials, origin and server prices",()=>{
  expect(checkoutConfig({})).toBeUndefined()
  const env = {ACADEMY_STRIPE_WEBHOOK_SECRET:"whsec_synthetic",ACADEMY_STRIPE_TEST_KEY:"sk_test_synthetic",ACADEMY_CHECKOUT_ORIGIN:"https://example.test"}
  expect(()=>checkoutConfig(env)).toThrow()
  expect(()=>checkoutConfig({ACADEMY_PRICE_PLN:"1200"})).toThrow()
  for (const value of ["","-2","0","0.1","1e3","100000000"])
    expect(()=>checkoutConfig({...env,ACADEMY_PRICE_PLN:value})).toThrow()
  const valid = {...env,ACADEMY_PRICE_EUR:"890"}
  for (const secret of [undefined,"","sk_test_secret"])
    expect(()=>checkoutConfig({...valid,ACADEMY_STRIPE_WEBHOOK_SECRET:secret})).toThrow()
  expect(()=>checkoutConfig({...valid,ACADEMY_SUPPORT_EMAIL:"invalid"})).toThrow()
  const config = checkoutConfig({...valid,ACADEMY_SUPPORT_EMAIL:"help@example.test"})
  expect(config?.supportEmail).toBe("help@example.test")
  expect(config?.prices).toEqual({EUR:890,PLN:undefined})
  expect(config?.provider.mode).toBe("test")
})
