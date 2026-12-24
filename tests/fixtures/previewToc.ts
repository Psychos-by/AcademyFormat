import { Operation } from "@academy/core"
import { openManuscript } from "@academy/docx"
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { withoutToc } from "./docx.ts"

// Force different pages and include two ordinary paragraphs promoted by role.
export async function previewToc() {
  const parts = unzipSync(withoutToc())
  parts["word/document.xml"] = strToU8(strFromU8(parts["word/document.xml"]!)
    .replace("<w:t>1. Metoda</w:t></w:r></w:p>", "$&<w:p><w:r><w:t>1.1. Dane</w:t></w:r></w:p>"))
  const manuscript = await openManuscript(zipSync(parts))
  const id = (text:string)=>manuscript.details.find(d=>d.text===text)!.id
  const source = {kind:"override",sourceId:"user"}
  const target = manuscript.blocks.find(b=>b.kind==="section")!.id
  const ops = [
    Operation.parse({type:"applyProperty",documentId:manuscript.documentId,
      rule:{target,feature:"insertToc",value:true,ruleId:"insert",source},
      toc:{headings:[{id:id("1. Metoda"),level:2},{id:id("1.1. Dane"),level:3}],
        titleIds:[],manualContents:false,ambiguousTitle:false}}),
    Operation.parse({type:"applyProperty",documentId:manuscript.documentId,
      rule:{target:id("Wstęp"),feature:"pageBreakBefore",value:true,ruleId:"break",source}}),
  ]
  return {manuscript,ops,output:await manuscript.revise(ops)}
}
