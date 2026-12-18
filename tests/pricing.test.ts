import { expect,test } from "vitest"
import { policyFor } from "../packages/server/src/pricing.ts"

test("versioned model rates and USD limits use integer nanodollars",()=>{
  expect(policyFor("gpt-5-mini",{ACADEMY_REVISION_USD:"0.001",ACADEMY_DOCUMENT_USD:"1",ACADEMY_DAILY_USD:"0"}))
    .toEqual({limits:{revision:1_000_000,document:1e9,daily:0},
      pricing:{version:"standard-2026-12-18",input:250,cached:25,output:2000}})
  expect(policyFor("other")).toEqual({limits:{}})
  const price = {model:"other",version:"v1",input:1,cached:0.125,output:5}
  const env = {ACADEMY_PRICING:JSON.stringify(price)}
  expect(policyFor("other",env).pricing).toEqual({version:"v1",input:1000,cached:125,output:5000})
  expect(()=>policyFor("gpt-5-mini",env)).toThrow()
  expect(()=>policyFor("other",{ACADEMY_DAILY_USD:"1"})).toThrow()
  for (const invalid of ["","-2","Infinity","NaN","0.0000000001"])
    expect(()=>policyFor("gpt-5-mini",{ACADEMY_DAILY_USD:invalid})).toThrow()
})

test("Luna prices default cache writes separately, including when budgets are enabled",()=>{
  const model = "gpt-6-luna"
  expect(policyFor(model,{ACADEMY_DAILY_USD:"1"}).pricing).toEqual({
    version:"standard-2026-12-18",input:100,cached:10,output:500,write:125,
  })
  const price = {model,version:"custom",input:0.1,cached:0.01,output:0.5,write:0.15}
  expect(policyFor(model,{ACADEMY_PRICING:JSON.stringify(price)}).pricing?.write).toBe(150)
})
