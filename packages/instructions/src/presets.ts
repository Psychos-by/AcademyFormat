import type { z } from "zod"
import { Rule, StableId } from "@academy/core"
import { Preset, profileFor, type Profile } from "./catalog.ts"
import { expandRoleRules } from "./resolve.ts"

export function expandProfile(profile:Profile|undefined,blocks:unknown,assignments:unknown,language?:string,numberedChapters?:ReadonlySet<string>) {
  const templates:Rule[] = []
  if (profile) {
    const source = {kind:"preset",sourceId:StableId.parse(profile.id),version:StableId.parse(profile.version)}
    for (const [target,settings] of Object.entries(profile.rules)) {
      for (const [feature,value] of Object.entries(settings)) {
        const ruleId = [source.sourceId,source.version,target,feature].join("-")
        templates.push(Rule.parse({target,feature,value,source,ruleId}))
      }
    }
  }
  const expanded = expandRoleRules(templates,blocks,assignments)
  if (profile?.numberedChapterPageBreak!==undefined && numberedChapters?.size) {
    for (const rule of expanded.rules.filter(r=>r.feature==="headingLevel" && r.value===1 && numberedChapters.has(r.target))) {
      expanded.rules.push(Rule.parse({source:rule.source,target:rule.target,ruleId:rule.ruleId+"-chapter",
        feature:"pageBreakBefore",value:profile.numberedChapterPageBreak}))
    }
  }
  const review = profile && {id:profile.id,version:profile.version,
    sources:profile.review?.sources ?? [],checks:profile.review?.checks ?? {}}
  return {
    ...expanded,
    version:profile?.version, sources:review?.sources.map(s=>s.url) ?? [], language,review,
    unsupported:["citationConversion","automaticCapitalization","complexTableLayout"],
  }
}

export function presetRules(name:z.infer<typeof Preset>,blocks:unknown,assignments:unknown,language?:string,numberedChapters?:ReadonlySet<string>) {
  return expandProfile(profileFor(Preset.parse(name)),blocks,assignments,language,numberedChapters)
}
