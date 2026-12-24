import { createHash } from "node:crypto"
import { proseRoles, captionRoles, safeTitleSetting, CompoundPatch, Conflict, PlanningInput, Role, Rule, plan } from "@academy/core"
import { z } from "zod"

// The server supplies source kinds. Only confirmed user decisions are overrides.
// Unconfirmed notes and guides have equal authority and may require review.
const priority = { preset: 0, guide: 1, note: 1, override: 2 }

export function resolveRules(input: unknown) {
  const candidates = Rule.array().parse(input)
  const ids = new Set<string>()
  const groups = new Map<string, Rule[]>()
  for (const candidate of candidates) {
    if (ids.has(candidate.ruleId)) throw Error("Duplicate rule ID")
    ids.add(candidate.ruleId)
    const key = candidate.target + ":" + candidate.feature
    const group = groups.get(key) ?? []
    group.push(candidate)
    groups.set(key, group)
  }

  const rules: Rule[] = []
  const conflicts: z.infer<typeof Conflict>[] = []
  const overridden: Rule[] = []
  const duplicates: Rule[] = []
  const pending: Rule[] = []
  for (const key of [...groups.keys()].sort()) {
    const group = groups.get(key)!
    group.sort((a, b) => priority[b.source.kind] - priority[a.source.kind] ||
      (a.ruleId < b.ruleId ? -1 : 1))
    const winner = group[0]!
    const peers = group.filter(r => priority[r.source.kind] === priority[winner.source.kind])
    overridden.push(...group.slice(peers.length))
    // Parsing the strict schema normalizes the property order of border objects.
    if (peers.some(r => JSON.stringify(r.value) !== JSON.stringify(winner.value))) {
      pending.push(...peers)
      conflicts.push(Conflict.parse({
        target: winner.target, feature: winner.feature, ruleIds: peers.map(r => r.ruleId),
      }))
    } else {
      rules.push(winner)
      duplicates.push(...peers.slice(1))
    }
  }
  return { rules, conflicts, overridden, duplicates, pending }
}

type Patch = z.infer<typeof CompoundPatch> & {target:string,source:Rule["source"],ruleId:string}
export function matchesScope(scope:string, assigned:string, followsHeading:boolean) {
  if (scope==="afterHeading") return followsHeading
  if (scope==="prose") return proseRoles.has(assigned)
  if (scope==="headings") return /^heading[123]$/.test(assigned)
  return assigned===scope || (scope==="caption" && captionRoles.has(assigned))
}

export function expandRoleRules(input: unknown, blocks: unknown, assignments: unknown,
  context?: {origins:Map<string,Rule>,patches:Patch[],prior:Rule[],incomplete:Set<Patch>,afterHeading?:Set<string>}) {
  // Role-scoped templates use the role name in place of a physical target ID.
  const templates = Rule.array().parse(input)
  const inventory = PlanningInput.parse({
    schemaVersion: 1, documentId: "scope", blocks, assignments, capabilities: {}, rules: [], conflicts: [],
  })
  plan(inventory) // Validate one compatible role per block before expanding scopes.
  const roles = new Map(inventory.assignments.map(a => [a.id, a.role]))
  const firstSection = inventory.blocks.find(b=>b.kind==="section")
  const titleSections = new Set(inventory.blocks.filter(b => roles.get(b.id) === "titlePage").map(b => b.sectionId))
  const rules: Rule[] = []
  const skipped: { target: string, ruleId: string, reason: "protected" | "unconfirmedHeader" }[] = []
  const unmatched: Rule[] = []
  const prior = new Map(context?.prior.map(r=>[r.target+":"+r.feature,r]))
  const proposals = [...templates.map(rule=>({rule,patch:false as const})),
    ...(context?.patches ?? []).map(rule=>({rule,patch:true as const}))]
  for (const proposal of proposals) {
    const conditional = proposal.rule.target==="afterHeading" && proposal.rule.feature==="firstLineMm"
    const scope = proposal.rule.target
    const role = conditional || scope==="prose" || scope==="headings" ? scope : Role.parse(scope)
    let matched = false
    for (const block of inventory.blocks) {
      if (proposal.rule.feature==="insertToc" && block!==firstSection) continue
      const assigned = roles.get(block.id)!
      if (!matchesScope(role,assigned,context?.afterHeading?.has(block.id) ?? false)) continue
      matched = true
      const target = block.id
      let template:Rule
      if (proposal.patch) {
        // Complete partial values only from the same physical target.
        const patch = proposal.rule
        const base = prior.get(target+":"+patch.feature)
        if (!base || typeof base.value!=="object") {
          context!.incomplete.add(patch)
          continue
        }
        template = Rule.parse({...patch,value:{...base.value,...patch.value}})
      } else template = proposal.rule
      if (((block.protected || titleSections.has(target)) && !(role === "section" && safeTitleSetting(template))) ||
          block.landscape && template.feature!=="insertToc" || ["titlePage", "layoutTable", "unknown"].includes(role)) {
        skipped.push({ target, ruleId: template.ruleId, reason: "protected" })
        continue
      }
      if (!block.confirmedHeader && (template.feature === "repeatHeader" || template.feature==="clearHeaderShading" ||
          (template.feature === "tableText" && template.value.header) ||
          (template.feature === "tableBorders" && template.value.headerBottom !== template.value.insideHorizontal))) {
        // A missing header must not prevent safe whole-table typography.
        if (template.feature==="tableText" && template.value.all) {
          const ruleId = createHash("sha256").update(template.ruleId+":"+target).digest("hex")
          context?.origins.set(ruleId,template)
          rules.push({...template,target,value:{all:template.value.all},ruleId})
        }
        skipped.push({ target, ruleId: template.ruleId, reason: "unconfirmedHeader" })
        continue
      }
      const ruleId = createHash("sha256").update(template.ruleId + ":" + target).digest("hex")
      context?.origins.set(ruleId,template)
      rules.push({ ...template, ruleId, target })
    }
    if (!matched) {
      if (proposal.patch) context!.incomplete.add(proposal.rule)
      else unmatched.push(proposal.rule)
    }
  }
  return { rules, skipped, unmatched }
}
