import { captionRoles, safeTitleSetting, sectionFeatures, PlanningInput, type Operation } from "./contracts.ts"

function indexUnique<T extends { id: string }>(items: T[]) {
  const index = new Map(items.map(item => [item.id, item]))
  if (index.size !== items.length) throw Error("Duplicate block ID")
  return index
}

// Only accepts resolved, explicitly targeted rules. Never return a partial plan.
export function plan(input: unknown): Operation[] {
  const data = PlanningInput.parse(input)
  if (data.conflicts.length) throw Error("Unresolved conflicts")
  const blocks = indexUnique(data.blocks)
  const assignments = indexUnique(data.assignments)
  if (blocks.size !== assignments.size) throw Error("Incomplete role inventory")
  for (const { id, role } of data.assignments) {
    const block = blocks.get(id)
    if (!block) throw Error("Unknown block ID")
    if (role === "unknown") continue
    const expected = role === "dataTable" || role === "layoutTable" ? "table"
      : role === "cell" || role === "figure" || role === "footnote" || role === "section"
      ? role : "paragraph"
    if (block.kind !== expected) throw Error("Incompatible role")
  }

  const titleSections = new Set(data.blocks.filter(b => assignments.get(b.id)?.role === "titlePage")
    .map(b => b.sectionId).filter(Boolean))
  const keys = new Set<string>()
  const ids = new Set<string>()
  const operations: Operation[] = []
  for (const rule of data.rules) {
    const { target, feature, ruleId } = rule
    const block = blocks.get(target)
    const role = assignments.get(target)?.role
    if (!block || !role) throw Error("Unknown target")
    if ((block.protected && !(role === "section" && safeTitleSetting(rule))) || ["unknown", "layoutTable", "titlePage"].includes(role))
      throw Error("Protected target")
    if (data.capabilities[feature] !== true) throw Error("Unsupported feature")
    if (block.kind === "cell") {
      const table = block.tableId && blocks.get(block.tableId)
      if (!table || table.kind !== "table" || table.protected || assignments.get(table.id)?.role !== "dataTable")
        throw Error("Unconfirmed data table")
    }
    if (feature === "captionParts" && !captionRoles.has(role)) throw Error("Expected caption")
    if (rule.feature === "headingLevel" && role !== "heading" + rule.value)
      throw Error("Heading level does not match role")
    if (sectionFeatures.has(feature)) {
      if (role !== "section" || (titleSections.has(target) && !safeTitleSetting(rule))) throw Error("Invalid or protected section")
      if (block.landscape && rule.source.kind !== "override") throw Error("Landscape requires explicit targeting")
    } else if (feature === "tableBorders" || feature === "repeatHeader" || feature === "tableText") {
      if (role !== "dataTable") throw Error("Expected data table")
      if ((feature === "repeatHeader" || (rule.feature === "tableText" && rule.value.header) ||
          (rule.feature === "tableBorders" && rule.value.headerBottom !== rule.value.insideHorizontal)) &&
          !block.confirmedHeader) throw Error("Unconfirmed header")
    } else if (block.kind !== "paragraph" && block.kind !== "cell" && block.kind !== "footnote") {
      throw Error("Expected text target")
    }
    const key = target + ":" + feature
    if (keys.has(key) || ids.has(ruleId)) throw Error("Duplicate rule or unresolved property")
    keys.add(key)
    ids.add(ruleId)
    operations.push({ type: "applyProperty", documentId: data.documentId, rule })
  }
  return operations.sort((a,b) => {
    const left = a.rule.target + ":" + a.rule.feature
    const right = b.rule.target + ":" + b.rule.feature
    return left < right ? -1 : left > right ? 1 : 0
  })
}
