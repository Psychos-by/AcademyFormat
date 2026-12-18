import { z } from "zod"
import { Rule } from "@academy/core"
import { apaReview } from "./apa.ts"
import { expandRoleRules } from "./resolve.ts"

const Preset = z.enum(["custom", "apa7", "apa7-pl"])

export function presetRules(name: z.infer<typeof Preset>, blocks: unknown, assignments: unknown,
  language?: string) {
  const id = Preset.parse(name)
  const review = id === "custom" ? undefined : apaReview(id)
  const source = {kind:"preset",sourceId:id,version:"v2"}
  const templates: Rule[] = []
  function add(target:string, settings:Record<string,unknown>) {
    for (const [feature,value] of Object.entries(settings)) {
      templates.push(Rule.parse({target,feature,value,source,ruleId:[id,source.version,target,feature].join("-")}))
    }
  }
  if (review) {
    // One permitted typeface, not a requirement to use this family over all others.
    const font = {fontFamily:"Times New Roman",fontSizePt:12}
    const double = {mode:"multiple",value:2}
    const paragraph = {...font,lineSpacing:double,spaceBeforePt:0,spaceAfterPt:0}
    const flush = {...paragraph,alignment:"left",leftIndentMm:0,rightIndentMm:0,firstLineMm:0}
    const margin = id==="apa7-pl" ? 25 : 25.4
    add("section", {marginTopMm:margin,marginBottomMm:margin,marginLeftMm:margin,marginRightMm:margin,
      ...(id==="apa7" ? {paperSize:"Letter"} : {})})
    add("body",{...flush,firstLineMm:12.7})
    add("abstract",flush)
    add("keywords",{...flush,firstLineMm:12.7})
    add("quote",{...flush,leftIndentMm:12.7})
    add("bibliography",{...flush,leftIndentMm:12.7,firstLineMm:-12.7})
    add("list",paragraph)
    add("caption",flush)
    if (id==="apa7-pl") add("footnote",paragraph)
    for (const level of [1,2,3]) {
      add("heading"+level,{...flush,alignment:level===1?"center":"left",bold:true,
        ...(level===3 ? {italic:true} : {}),keepWithNext:true})
    }
    add("dataTable",{
      tableBorders:{top:"single",bottom:"single",headerBottom:"single",left:"none",right:"none",
        insideHorizontal:"none",insideVertical:"none"},
      tableText:{all:font,header:{alignment:"center"},firstColumn:{alignment:"left"},body:{alignment:"center"}},
    })
  }
  return {
    ...expandRoleRules(templates,blocks,assignments),
    version:source.version, sources:review?.sources.map(s=>s.url) ?? [], language,review,
    unsupported:["citationConversion","automaticCapitalization","complexTableLayout"],
  }
}
