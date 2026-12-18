import type { AnalysisProvider, AnalysisRequest } from "./analysis.ts"

function conservative(request: AnalysisRequest) {
  if (request.task==="resolve") return {ruleId:null,reason:"Uncertain"}
  if (request.task === "structure") {
    return { assignments: request.blocks.map(({id}) => ({ id, role: "unknown" })) }
  }
  return { proposals: [], warnings: request.blocks.map(({id}) => ({ id, reason: "unsupported" })) }
}

// Record counts only. Tests may supply scripted model replies without logging documents.
export class FakeProvider implements AnalysisProvider {
  readonly version = "offline-v2"
  resolutionCalls = 0
  readonly calls = { structure: 0, requirements: 0 }
  readonly #reply: (request: AnalysisRequest) => unknown

  constructor(reply: (request: AnalysisRequest) => unknown = conservative) {
    this.#reply = reply
  }

  async analyze(request: AnalysisRequest) {
    if (request.task==="resolve") this.resolutionCalls++
    else this.calls[request.task]++
    return this.#reply(request)
  }
}

// Local test mode recognizes native Word headings. The APA border rule is
// gated by the adapter's protected-table and confirmed-header checks.
export function offlineProvider() {
  return new FakeProvider(request => {
    if (request.task !== "structure") return conservative(request)
    return {assignments:request.blocks.map(({id,kind,style}) => ({
      id, role:kind==="table" ? "dataTable" :
        kind==="paragraph" && /^Heading[1-3]$/i.test(style ?? "") ? style!.toLowerCase() : "unknown",
    }))}
  })
}
