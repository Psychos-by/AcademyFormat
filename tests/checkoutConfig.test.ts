import { expect,test } from "vitest"
import { checkoutConfig } from "../packages/server/src/checkoutConfig.ts"

test("P25 requires explicit sandbox credentials, origin and server prices",()=>{
  expect(checkoutConfig({})).toBeUndefined()
  const env = {ACADEMY_STRIPE_TEST_KEY:"sk_test_synthetic",ACADEMY_CHECKOUT_ORIGIN:"https://example.test"}
  expect(()=>checkoutConfig(env)).toThrow()
  expect(()=>checkoutConfig({ACADEMY_PRICE_PLN:"1200"})).toThrow()
  for (const value of ["","-2","0","0.1","1e3","100000000"])
    expect(()=>checkoutConfig({...env,ACADEMY_PRICE_PLN:value})).toThrow()
  const config = checkoutConfig({...env,ACADEMY_PRICE_EUR:"890"})
  expect(config?.prices).toEqual({EUR:890,PLN:undefined})
  expect(config?.provider.mode).toBe("test")
})
