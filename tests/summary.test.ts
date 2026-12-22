import {expect,test} from "vitest"
import {results,type Report} from "../apps/web/Summary.tsx"

test("T09 separate inferred settings from catalog rules and flag them for review",()=>{
  const report:Report = {
    rules:[{source:{kind:"preset",sourceId:"inferred",version:"v1"},ruleId:"r",target:"a",
      feature:"fontSizePt",value:12}],
    assignments:[{id:"a",role:"heading1"}],outline:[],guides:[],guideWarnings:[],
    documentWarnings:[],warnings:[],skipped:[],unmatched:[],missingFonts:[],
    comparison:{items:[],checks:[{ruleId:"r",status:"changed"}],unverified:0},
  }
  expect(results(report).checks[0]?.source).toBe("AI-inferred style")
  expect(results(report).notices[0]).toContain("style guide")
  report.rules[0]!.source.sourceId = "apa7"
  expect(results(report).checks[0]?.source).toBe("Selected standard")
  expect(results(report).notices).toEqual([])
})
