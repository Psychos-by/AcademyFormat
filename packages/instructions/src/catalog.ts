import type { Role, Rule } from "@academy/core"
import { z } from "zod"
import { apaReview } from "./apa.ts"

type Settings = { [K in Rule["feature"]]?: Extract<Rule,{feature:K}>["value"] }
export type Profile = {
  id:string
  version:string
  label:string
  option:string
  aliases:readonly string[]
  numberedChapterPageBreak?:boolean
  description:string
  review?:{sources:{label:string,url:string}[], checks:Record<string,string[]>}
  rules:Partial<Record<z.infer<typeof Role>,Settings>>
}

// Profile data is shared by the selector, analysis and rule compiler.
const font = {fontFamily:"Times New Roman",fontSizePt:12}
const paragraph = {...font,color:"000000",lineSpacing:{mode:"multiple",value:2},spaceBeforePt:0,spaceAfterPt:0} as const
const flush = {...paragraph,alignment:"left",leftIndentMm:0,rightIndentMm:0,firstLineMm:0} as const
const body = {...flush,firstLineMm:12.7}
const heading = {...flush,bold:true,underline:false,italic:false,keepWithNext:true}
const common = {
  body,introduction:body,conclusions:body,appendix:body,abstract:flush,keywords:body,
  quote:{...flush,leftIndentMm:12.7},bibliography:{...flush,leftIndentMm:12.7,firstLineMm:-12.7},
  list:paragraph,caption:flush,
  heading1:{...heading,headingLevel:1,alignment:"center"},
  heading2:{...heading,pageBreakBefore:false,headingLevel:2},
  heading3:{...heading,pageBreakBefore:false,headingLevel:3,italic:true},
  dataTable:{
    clearHeaderShading:true,
    tableBorders:{top:"single",bottom:"single",headerBottom:"single",left:"none",right:"none",
      insideHorizontal:"none",insideVertical:"none"},
    tableText:{all:font,header:{alignment:"center"},firstColumn:{alignment:"left"},body:{alignment:"center"}},
  },
} satisfies Profile["rules"]
const description = "Defaults include Times New Roman 12 pt and double spacing. Review manual checks, including citations and page numbering, after formatting."
export const profiles = [
  {id:"apa7",version:"v5",numberedChapterPageBreak:false,label:"APA 7",option:"APA 7",aliases:["apa7","apa 7"],description,
    review:apaReview("apa7"),rules:{...common,section:{paperSize:"Letter",
      marginTopMm:25.4,marginBottomMm:25.4,marginLeftMm:25.4,marginRightMm:25.4}}},
  {id:"apa7-pl",version:"v5",numberedChapterPageBreak:false,label:"Polish APA 7",option:"APA 7 (Polish)",aliases:["apa7-pl"],description,
    review:apaReview("apa7-pl"),rules:{...common,footnote:paragraph,section:{
      marginTopMm:25,marginBottomMm:25,marginLeftMm:25,marginRightMm:25}}},
] as const satisfies readonly Profile[]

export const ProfileId = z.enum(profiles.map(profile=>profile.id))
export const Preset = z.enum(["custom",...ProfileId.options])
export function profileFor(id:string):Profile|undefined {
  return profiles.find(p=>p.id===id)
}
export function profileAlias(note:string) {
  const name = note.toLowerCase().replace(/\s+/g,"")
  return profiles.find(p=>p.aliases.some(alias=>alias.replace(/\s+/g,"")===name))?.id
}
