import { proseRoles, captionRoles, compatibleRole, safeTitleSetting, sectionFeatures, PlanningInput, type Operation } from "./contracts.ts"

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
    if (!compatibleRole(block.kind, role)) throw Error("Incompatible role")
  }

  const titleSections = new Set(data.blocks.filter(b => assignments.get(b.id)?.role === "titlePage")
    .map(b => b.sectionId).filter(Boolean))
  const breakBefore = new Map<string,string>()
  const targets = new Set(data.rules.map(rule=>rule.target))
  for (const [i,block] of data.blocks.entries()) {
    const gap = data.blocks[i-1]
    const before = data.blocks[i-2]
    if (!gap?.standalonePageBreak || gap.protected || targets.has(gap.id) || !before || before.protected ||
        before.sectionId!==block.sectionId || gap.sectionId!==block.sectionId ||
        assignments.get(gap.id)?.role!=="unknown") continue
    const preceding = assignments.get(before.id)!.role
    if (proseRoles.has(preceding) || preceding==="list" || preceding==="quote") breakBefore.set(block.id,gap.id)
  }
  const keys = new Set<string>()
  const ids = new Set<string>()
  const operations: Operation[] = []
  const firstSection = data.blocks.find(b=>b.kind==="section")
  function tocContext() {
    const headings: NonNullable<Operation["toc"]>["headings"] = []
    const titleIds:string[] = []
    let manualContents = false
    for (const {id,protected:locked} of data.blocks) {
      const {role} = assignments.get(id)!
      if (role==="titlePage") titleIds.push(id)
      if (role==="contents") manualContents = true
      if (!locked && (role==="heading1" || role==="heading2" || role==="heading3"))
        headings.push({id,level:role==="heading1" ? 1 : role==="heading2" ? 2 : 3})
    }
    return {headings,titleIds,manualContents,ambiguousTitle:data.titleStatus==="review"}
  }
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
      if (feature==="insertToc") {
        if (block!==firstSection || rule.source.kind==="preset") throw Error("Invalid contents request")
      } else if (block.landscape && rule.source.kind !== "override") throw Error("Landscape requires explicit targeting")
    } else if (feature === "tableBorders" || feature === "repeatHeader" || feature === "clearHeaderShading" || feature === "tableText") {
      if (role !== "dataTable") throw Error("Expected data table")
      if ((feature === "repeatHeader" || feature === "clearHeaderShading" || (rule.feature === "tableText" && rule.value.header) ||
          (rule.feature === "tableBorders" && rule.value.headerBottom !== rule.value.insideHorizontal)) &&
          !block.confirmedHeader) throw Error("Unconfirmed header")
    } else if (block.kind !== "paragraph" && block.kind !== "cell" && block.kind !== "footnote") {
      throw Error("Expected text target")
    }
    const key = target + ":" + feature
    if (keys.has(key) || ids.has(ruleId)) throw Error("Duplicate rule or unresolved property")
    keys.add(key)
    ids.add(ruleId)
    operations.push({ type: "applyProperty", documentId: data.documentId, rule,
      ...(feature==="insertToc" && rule.value ? {toc:tocContext()} : {}),
      ...(feature==="pageBreakBefore" && rule.value===false && /^heading[123]$/.test(role) &&
        breakBefore.has(target) ? {removeBreakId:breakBefore.get(target)!} : {}),
      ...(feature==="firstLineMm" && proseRoles.has(role) ? {normalizeIndent:true as const} : {}) })
  }
  return operations.sort((a,b) => {
    const left = a.rule.target + ":" + a.rule.feature
    const right = b.rule.target + ":" + b.rule.feature
    return left < right ? -1 : left > right ? 1 : 0
  })
}
