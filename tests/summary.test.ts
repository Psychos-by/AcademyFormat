import {expect,test} from "vitest"
import {results,type Report} from "../apps/web/Summary.tsx"

test("T07 flag uncertain paragraphs and tables without exposing manuscript text or internal roles",()=>{
  const outline:Report["outline"] = [
    {id:"p1",kind:"paragraph",text:"Synthetic first fragment"},
    {id:"p2",kind:"paragraph",text:"Synthetic second fragment"},
    {id:"t1",kind:"table"},
    {id:"spacer",kind:"paragraph",text:"  \t"},
    {id:"cell",kind:"cell",parentId:"t1"},
    {id:"inside",kind:"paragraph",parentId:"cell",text:"Cell value"},
    {id:"nested",kind:"table",parentId:"cell"},
    {id:"warned",kind:"table"},
    {id:"section",kind:"section"},
  ]
  const report:Report = {
    outline,assignments:outline.map(({id})=>({id,role:"unknown"})),
    documentWarnings:[{target:"warned",reason:"protected-layout"}],
    rules:[],guides:[],guideWarnings:[],warnings:[],skipped:[],unmatched:[],missingFonts:[],
  }
  expect(results(report).notices).toEqual([
    "Check tables with a custom layout. Their formatting was preserved.",
    "Check paragraph formatting in Word. We skipped paragraphs whose purpose was unclear. (2)",
    "Check table formatting in Word. We skipped tables whose purpose was unclear.",
  ])
})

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

test("P19 gives separate instructions for an existing field, manual contents and unclear placement",()=>{
  function notice(reason:string) {
    return results({outline:[],assignments:[],rules:[],guides:[],guideWarnings:[],warnings:[],skipped:[],
      unmatched:[],missingFonts:[],documentWarnings:[{target:"doc",reason}]}).notices
  }
  expect(notice("toc-refresh-required")).toEqual(["Refresh the table of contents in Word to update page numbers."])
  expect(notice("toc-manual")).toEqual([expect.stringContaining("manual list")])
  expect(notice("toc-ambiguous")).toEqual([expect.stringContaining("placement")])
})
