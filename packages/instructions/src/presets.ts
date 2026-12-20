import type { z } from "zod"
import { Rule, StableId } from "@academy/core"
import { Preset, profileFor, type Profile } from "./catalog.ts"
import { expandRoleRules } from "./resolve.ts"

export function expandProfile(profile:Profile|undefined,blocks:unknown,assignments:unknown,language?:string) {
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
  const review = profile && {id:profile.id,version:profile.version,
    sources:profile.review?.sources ?? [],checks:profile.review?.checks ?? {}}
  return {
    ...expandRoleRules(templates,blocks,assignments),
    version:profile?.version, sources:review?.sources.map(s=>s.url) ?? [], language,review,
    unsupported:["citationConversion","automaticCapitalization","complexTableLayout"],
  }
}

export function presetRules(name:z.infer<typeof Preset>,blocks:unknown,assignments:unknown,language?:string) {
  return expandProfile(profileFor(Preset.parse(name)),blocks,assignments,language)
}
