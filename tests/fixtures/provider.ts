import { FakeProvider } from "@academy/intelligence"

// Scripted vocabulary for the combined AB fixture, shared by HTTP, browser and local demo.
export function scriptedProvider() {
  return new FakeProvider(req => {
    if (req.task==="resolve") return {
      ruleId:req.blocks.find(b=>b.rule.value===14)?.id ?? null,reason:"Explicit guide",
    }
    if (req.task==="structure") return {assignments:req.blocks.map(b=>({id:b.id,
      role:b.kind==="section" ? "section" : b.style==="Title" ? "titlePage" : b.style==="Heading1" ? "heading1" : b.text==="Analiza wyników." ? "abstract" : b.text.startsWith("Zażółć") ? "body" : b.kind==="table" ? "dataTable" :
        b.style==="Caption" ? "caption":"unknown"}))}
    const proposals = []
    const warnings = []
    for (const {id,text} of req.blocks) {
      const start = proposals.length
      const size = text.match(/\b(12|14)\b/)
      if (size) proposals.push({id,target:"prose",feature:"fontSizePt",value:Number(size[1])})
      if (/minimal (table )?borders/i.test(text)) proposals.push({id,target:"dataTable",feature:"tableBorders",value:{
        top:"single",bottom:"single",headerBottom:"single",insideHorizontal:"none",insideVertical:"none",left:"none",right:"none"}})
      if (/caption/i.test(text) && /italic/i.test(text)) proposals.push({id,target:"caption",feature:"italic",value:true})
      if (proposals.length===start) warnings.push({id,reason:"Unsupported demo request"})
    }
    return {warnings,proposals}
  })
}
