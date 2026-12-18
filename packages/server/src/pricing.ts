import { z } from "zod"
import type { Limits, Pricing } from "@academy/persistence"

// Standard text rates in nanodollars per token. See README for model cards.
const standard:Record<string,[input:number,cached:number,output:number,write?:number]> = {
  "gpt-4o":[2500,1250,10000],
  "gpt-4o-mini":[150,75,600],
  "gpt-4.1":[2000,500,8000],
  "gpt-4.1-mini":[400,100,1600],
  "gpt-5":[1250,125,10000],
  "gpt-5-nano":[50,5,400],
  "gpt-5-mini":[250,25,2000],
  "gpt-5.2":[1750,175,14000],
  "gpt-5.4":[2500,250,15000],
  "gpt-5.4-nano":[200,20,1250],
  "gpt-5.4-mini":[750,75,4500],
  "gpt-6-luna":[100,10,500,125],
}
const rate = z.number().min(0).max(10000).multipleOf(0.001)
const override = z.strictObject({
  model:z.string(),version:z.string().regex(/^[\w.-]{1,64}$/),
  input:rate,cached:rate,output:rate,write:rate.optional(),
}).refine(value=>value.cached<=value.input)
export type Policy = {pricing?:Pricing,limits:Limits}

export function policyFor(model:string|undefined,env:NodeJS.ProcessEnv={}):Policy {
  const limits:Limits = {}
  for (const scope of ["revision","document","daily"] as const) {
    const value = env["ACADEMY_"+scope.toUpperCase()+"_USD"]
    if (value===undefined) continue
    if (!/^\d{1,6}(\.\d{1,9})?$/.test(value)) throw Error("Invalid AI budget")
    limits[scope] = Math.round(Number(value)*1e9)
  }
  if (!model) return {limits}
  if (env.ACADEMY_PRICING!==undefined) {
    const price = override.parse(JSON.parse(env.ACADEMY_PRICING))
    if (price.model!==model) throw Error("Incorrect price model")
    const write = price.write===undefined ? standard[model]?.[3] : Math.round(price.write*1000)
    return {limits,pricing:{version:price.version,input:Math.round(price.input*1000),
      cached:Math.round(price.cached*1000),output:Math.round(price.output*1000),
      ...(write===undefined?{}:{write})}}
  }
  if (Object.hasOwn(standard,model)) {
    const [input,cached,output,write] = standard[model]!
    return {limits,pricing:{version:"standard-2026-12-18",input,cached,output,...(write===undefined?{}:{write})}}
  }
  if (Object.keys(limits).length) throw Error("Missing model pricing for AI budget")
  return {limits}
}
