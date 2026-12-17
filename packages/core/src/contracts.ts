import { z } from "zod"

// Opaque within one immutable document version. Never expose package paths or XML.
export const StableId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/)
export const BlockKind = z.enum(["paragraph", "table", "cell", "section", "figure", "footnote"])
export const Block = z.strictObject({
  id: StableId,
  kind: BlockKind,
  protected: z.boolean(),
  confirmedHeader: z.boolean().optional(),
}).refine(b => b.confirmedHeader === undefined || b.kind === "table")

export const Role = z.enum([
  "unknown", "titlePage", "abstract", "keywords", "contents", "introduction",
  "heading1", "heading2", "heading3", "body", "quote", "list", "caption",
  "bibliography", "conclusions", "appendix", "dataTable", "layoutTable",
  "cell", "figure", "footnote", "section",
])
export const Assignment = z.strictObject({ id: StableId, role: Role })

export const SourceLocation = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("guide"), sourceId: StableId, blockId: StableId,
    page: z.int().positive().optional() }),
  z.strictObject({ kind: z.literal("note"), sourceId: StableId, line: z.int().positive() }),
  z.strictObject({ kind: z.literal("preset"), sourceId: StableId, version: StableId }),
  z.strictObject({ kind: z.literal("override"), sourceId: StableId }),
])

export const RevisionState = z.enum([
  "QUEUED", "ANALYZING", "NEEDS_REVIEW", "FORMATTING", "VALIDATING",
  "RENDERING", "READY", "FAILED", "CANCELLED", "EXPIRED",
])

const line = z.enum(["single", "none"])
const borders = z.strictObject({
  top: line, left: line, bottom: line, right: line,
  insideHorizontal: line, insideVertical: line, headerBottom: line,
})

// One property per resolved rule. Omission means there is no rule for that property.
function property<K extends string, V extends z.ZodType>(feature: K, value: V) {
  return z.strictObject({
    ruleId: StableId, source: SourceLocation, target: StableId,
    feature: z.literal(feature), value,
  })
}

export const Rule = z.discriminatedUnion("feature", [
  property("fontFamily", z.string().trim().min(1).max(128).regex(/^[^\p{Cc}<>]+$/u)),
  property("fontSizePt", z.number().min(1).max(400)),
  property("bold", z.boolean()),
  property("italic", z.boolean()),
  property("underline", z.boolean()),
  property("alignment", z.enum(["left","center","right","justify"])),
  property("spaceBeforePt", z.number().min(0).max(1584)),
  property("spaceAfterPt", z.number().min(0).max(1584)),
  property("keepWithNext", z.boolean()),
  property("pageBreakBefore", z.boolean()),
  property("firstLineMm", z.number().min(-500).max(500)),
  property("tableBorders", borders),
  property("repeatHeader", z.boolean()),
])
export type Rule = z.infer<typeof Rule>
export const Feature = z.enum(Rule.options.map(option => option.shape.feature.value))
export const Capabilities = z.partialRecord(Feature, z.boolean())

export const Conflict = z.strictObject({
  target: StableId, feature: Feature,
  ruleIds: z.array(StableId).min(2).refine(ids => new Set(ids).size === ids.length),
})
export const Operation = z.strictObject({
  type: z.literal("applyProperty"), documentId: StableId, rule: Rule,
})
export type Operation = z.infer<typeof Operation>
export const PlanningInput = z.strictObject({
  schemaVersion: z.literal(1),
  documentId: StableId,
  blocks: z.array(Block).min(1),
  assignments: z.array(Assignment),
  capabilities: Capabilities,
  rules: z.array(Rule),
  conflicts: z.array(Conflict),
})
