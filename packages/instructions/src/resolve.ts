import { createHash } from "node:crypto"
import { captionRoles, safeTitleSetting, Conflict, PlanningInput, Role, Rule, plan } from "@academy/core"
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

export function expandRoleRules(input: unknown, blocks: unknown, assignments: unknown) {
  // Role-scoped templates use the role name in place of a physical target ID.
  const templates = Rule.array().parse(input)
  const inventory = PlanningInput.parse({
    schemaVersion: 1, documentId: "scope", blocks, assignments, capabilities: {}, rules: [], conflicts: [],
  })
  plan(inventory) // Validate one compatible role per block before expanding scopes.
  const roles = new Map(inventory.assignments.map(a => [a.id, a.role]))
  const titleSections = new Set(inventory.blocks.filter(b => roles.get(b.id) === "titlePage").map(b => b.sectionId))
  const rules: Rule[] = []
  const skipped: { target: string, ruleId: string, reason: "protected" | "unconfirmedHeader" }[] = []
  const unmatched: Rule[] = []
  for (const template of templates) {
    const role = Role.parse(template.target)
    let matched = false
    for (const block of inventory.blocks) {
      const assigned = roles.get(block.id)!
      if (assigned !== role && !(role === "caption" && captionRoles.has(assigned))) continue
      matched = true
      const target = block.id
      if (((block.protected || titleSections.has(target)) && !(role === "section" && safeTitleSetting(template))) ||
          block.landscape || ["titlePage", "layoutTable", "unknown"].includes(role)) {
        skipped.push({ target, ruleId: template.ruleId, reason: "protected" })
        continue
      }
      if (!block.confirmedHeader && (template.feature === "repeatHeader" ||
          (template.feature === "tableText" && template.value.header) ||
          (template.feature === "tableBorders" && template.value.headerBottom !== template.value.insideHorizontal))) {
        skipped.push({ target, ruleId: template.ruleId, reason: "unconfirmedHeader" })
        continue
      }
      const ruleId = createHash("sha256").update(template.ruleId + ":" + target).digest("hex")
      rules.push({ ...template, ruleId, target })
    }
    if (!matched) unmatched.push(template)
  }
  return { rules, skipped, unmatched }
}
