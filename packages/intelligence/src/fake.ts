import type { AnalysisProvider, AnalysisRequest } from "./analysis.ts"

function conservative(request: AnalysisRequest) {
  if (request.task === "structure") {
    return { assignments: request.blocks.map(({id}) => ({ id, role: "unknown" })) }
  }
  return { proposals: [], warnings: request.blocks.map(({id}) => ({ id, reason: "unsupported" })) }
}

// Record counts only. Tests may supply scripted model replies without logging documents.
export class FakeProvider implements AnalysisProvider {
  readonly version = "offline-v1"
  readonly calls = { structure: 0, requirements: 0 }
  readonly #reply: (request: AnalysisRequest) => unknown

  constructor(reply: (request: AnalysisRequest) => unknown = conservative) {
    this.#reply = reply
  }

  async analyze(request: AnalysisRequest) {
    this.calls[request.task]++
    return this.#reply(request)
  }
}
