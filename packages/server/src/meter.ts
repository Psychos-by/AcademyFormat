import { AnalysisFailure, type AnalysisProvider, type AnalysisRequest, type TokenUsage } from "@academy/intelligence"
import type { Store } from "@academy/persistence"
import type { Policy } from "./pricing.ts"

export async function meteredAnalysis(store:Store,lease:string,provider:AnalysisProvider,
  input:AnalysisRequest,policy:Policy) {
  const step = input.task
  let finish:Awaited<ReturnType<Store["beginStep"]>>|undefined
  let tokens:TokenUsage|undefined
  let ok = false
  if (!provider.model) finish = await store.beginStep(lease,{step,kind:"offline"})
  try {
    const response = await provider.analyze(input,{
      async beforeRequest(model,bytes,maxOutput) {
        if (finish || model!==provider.model) throw Error("Unexpected model request")
        // Deliberately conservative estimate for text, schema and message framing.
        const {pricing} = policy
        const reserve = pricing ? (bytes+1024)*Math.max(pricing.input,pricing.write??0)+maxOutput*pricing.output : 0
        try {
          finish = await store.beginStep(lease,{step,kind:"openai",model,reserve,...policy})
        } catch (error) {
          if (error instanceof Error && error.message==="AI budget exceeded") throw new AnalysisFailure("budget")
          throw error
        }
      },
      usage(value) { tokens = value },
    })
    ok = true
    return response
  } finally {
    await finish?.(ok,tokens)
  }
}
