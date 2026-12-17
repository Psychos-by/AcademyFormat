import { mkdirSync, writeFileSync } from "node:fs"
import { plan } from "@academy/core"
import { openManuscript, tableCapabilities } from "@academy/docx"
import { AnalysisSession, FakeProvider } from "@academy/intelligence"
import { fixture } from "./fixtures/docx.ts"

// Run with node tests/table-example.ts. Synthetic batch only.
export async function tableExample() {
  const input = fixture("B")
  const manuscript = await openManuscript(input)
  const target = manuscript.blocks.find(b => b.kind === "table")!.id
  const provider = new FakeProvider(req => req.task === "structure" ? {
    assignments: req.blocks.map(({id}) => ({id, role:id === target ? "dataTable" : "unknown"})),
  } : {
    proposals: [{id:req.blocks[0]!.id,target:"dataTable",feature:"tableText",value:{
      all:{fontFamily:"Arial",fontSizePt:11,spaceAfterPt:3,lineSpacing:{mode:"multiple",value:1.15}},
      header:{alignment:"center"}, firstColumn:{alignment:"left"}, body:{alignment:"center"},
    }}],warnings:[],
  })
  const session = new AnalysisSession(provider)
  const result = await session.analyze({
    ...manuscript, preset:"apa7-pl",
    requirements:[{source:{kind:"note",sourceId:"settings",line:1},
      text:"Use Arial 11 pt with 1.15 line spacing and 3 pt after. Center headers and values. Left-align labels."}],
  })
  const ops = plan({schemaVersion:1,documentId:manuscript.documentId,blocks:manuscript.blocks,
    capabilities:tableCapabilities,assignments:result.assignments,rules:result.rules,conflicts:result.conflicts})
  const output = await manuscript.revise(ops)
  session.dispose()
  return {input, manuscript, ops, output, provider}
}

if (import.meta.main) {
  const {input,ops,output,provider} = await tableExample()
  mkdirSync("artifacts/tables",{recursive:true})
  writeFileSync("artifacts/tables/original.docx",input)
  writeFileSync("artifacts/tables/formatted.docx",output)
  console.log("Synthetic operations",ops.map(op => op.rule.feature),"offline calls",provider.calls)
}
