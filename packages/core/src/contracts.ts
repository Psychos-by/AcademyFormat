import { z } from "zod"

// Opaque within one immutable document version. Never expose package paths or XML.
export const StableId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/)
export const BlockKind = z.enum(["paragraph", "table", "cell", "section", "figure", "footnote"])
export const Block = z.strictObject({
  id: StableId,
  kind: BlockKind,
  protected: z.boolean(),
  tableId: StableId.optional(),
  sectionId: StableId.optional(),
  landscape: z.boolean().optional(),
  pageStart: z.enum(["missing","manual","before","unsafe"]).optional(),
  standalonePageBreak: z.literal(true).optional(),
  confirmedHeader: z.boolean().optional(),
}).refine(b => b.confirmedHeader === undefined || b.kind === "table")

export const Role = z.enum([
  "unknown", "titlePage", "abstract", "keywords", "contents", "introduction",
  "heading1", "heading2", "heading3", "body", "quote", "list", "caption", "figureCaption", "tableCaption",
  "bibliography", "conclusions", "appendix", "dataTable", "layoutTable",
  "cell", "figure", "footnote", "section",
])
export const Assignment = z.strictObject({ id: StableId, role: Role })

export function compatibleRole(kind: string, role: z.infer<typeof Role>) {
  if (role === "unknown") return true
  const expected = role === "dataTable" || role === "layoutTable" ? "table"
    : role === "cell" || role === "figure" || role === "footnote" || role === "section"
      ? role : "paragraph"
  return kind === expected
}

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

const lineSpacing = z.discriminatedUnion("mode", [
  z.strictObject({mode:z.literal("multiple"), value:z.number().min(0.1).max(10)}),
  z.strictObject({mode:z.enum(["exact","atLeast"]), value:z.number().min(1).max(1584)}),
])
const text = {
  fontFamily: z.string().trim().min(1).max(128).regex(/^[^\p{Cc}<>]+$/u),
  fontSizePt: z.number().min(1).max(400),
  alignment: z.enum(["left","center","right","justify"]),
  spaceBeforePt: z.number().min(0).max(1584),
  spaceAfterPt: z.number().min(0).max(1584),
  lineSpacing,
}
const nonempty = (obj: object) => Object.values(obj).some(value => value !== undefined)
const cellStyle = z.strictObject(text).partial().refine(nonempty)
const tableText = z.strictObject({
  all: cellStyle, body: cellStyle, firstColumn: cellStyle, header: cellStyle,
}).partial().refine(nonempty)

const mm = z.number().min(0).max(500)
const numbering = z.strictObject({
  alignment:z.enum(["left","center","right"]), fontFamily:text.fontFamily,
  fontSizePt:text.fontSizePt, hideFirst:z.boolean(),
})
const captionParts = z.strictObject({numberBold:z.boolean(), titleItalic:z.boolean()})
export const CompoundPatch = z.discriminatedUnion("feature",[
  z.strictObject({feature:z.literal("captionParts"),value:captionParts.partial().refine(nonempty)}),
  z.strictObject({feature:z.literal("pageNumbering"),value:numbering.partial().refine(nonempty)}),
  z.strictObject({feature:z.literal("tableBorders"),value:borders.partial().refine(nonempty)}),
])
const pageLayoutProperties = [
  property("paperSize", z.enum(["A4","A5","Letter","Legal"])),
  property("orientation", z.enum(["portrait","landscape"])),
  property("marginTopMm", mm), property("marginBottomMm", mm),
  property("marginLeftMm", mm), property("marginRightMm", mm),
  property("headerDistanceMm", mm), property("footerDistanceMm", mm), property("gutterMm", mm),
] as const
const pageLayoutFeatures = new Set<string>(pageLayoutProperties.map(p => p.shape.feature.value))
const sectionProperties = [
  property("pageNumbering", numbering),
  property("refreshToc", z.boolean()),
  property("insertToc", z.boolean()),
  ...pageLayoutProperties,
] as const
export const sectionFeatures = new Set<string>(sectionProperties.map(p => p.shape.feature.value))

export const Rule = z.discriminatedUnion("feature", [
  ...sectionProperties,
  property("captionParts", captionParts),
  property("color", z.string().regex(/^[0-9a-fA-F]{6}$/)),
  property("headingLevel", z.union([z.literal(1), z.literal(2), z.literal(3)])),
  property("leftIndentMm", z.number().min(-500).max(500)),
  property("rightIndentMm", z.number().min(-500).max(500)),
  property("keepTogether", z.boolean()),
  property("widowControl", z.boolean()),
  property("fontFamily", text.fontFamily),
  property("fontSizePt", text.fontSizePt),
  property("bold", z.boolean()),
  property("italic", z.boolean()),
  property("underline", z.boolean()),
  property("alignment", text.alignment),
  property("spaceBeforePt", text.spaceBeforePt),
  property("spaceAfterPt", text.spaceAfterPt),
  property("lineSpacing", lineSpacing),
  property("tableText", tableText),
  property("keepWithNext", z.boolean()),
  property("pageBreakBefore", z.boolean()),
  property("firstLineMm", z.number().min(-500).max(500)),
  property("tableBorders", borders),
  property("clearHeaderShading", z.boolean()),
  property("repeatHeader", z.boolean()),
])
export type Rule = z.infer<typeof Rule>
export const captionRoles = new Set<string>(["caption","figureCaption","tableCaption"])
// Shared by scope expansion, the planner and the DOCX adapter. A title
// protects its content, but page layout belongs to the whole Word section.
export const safeTitleSetting = (rule:Rule) => pageLayoutFeatures.has(rule.feature) ||
  rule.feature === "refreshToc" || rule.feature === "insertToc" ||
  (rule.feature === "pageNumbering" && rule.value.hideFirst)
export const Feature = z.enum(Rule.options.map(option => option.shape.feature.value))
export const Capabilities = z.partialRecord(Feature, z.boolean())

export const Conflict = z.strictObject({
  target: StableId, feature: Feature,
  ruleIds: z.array(StableId).min(2).refine(ids => new Set(ids).size === ids.length),
})
export const proseRoles = new Set(["body","introduction","conclusions","appendix"])
export const Operation = z.strictObject({
  type: z.literal("applyProperty"), documentId: StableId, rule: Rule,
  toc: z.strictObject({
    headings:z.array(z.strictObject({id:StableId,level:z.union([z.literal(1),z.literal(2),z.literal(3)])})).max(20_000),
    manualContents:z.boolean(), ambiguousTitle:z.boolean(), titleIds:z.array(StableId).max(20_000),
  }).optional(),
  removeBreakId: StableId.optional(),
  normalizeIndent: z.literal(true).optional(),
})
export type Operation = z.infer<typeof Operation>
export const PlanningInput = z.strictObject({
  schemaVersion: z.literal(1),
  titleStatus: z.enum(["none","detected","review"]).optional(),
  documentId: StableId,
  blocks: z.array(Block).min(1),
  assignments: z.array(Assignment),
  capabilities: Capabilities,
  rules: z.array(Rule),
  conflicts: z.array(Conflict),
})

// Only verified differences belong here. Keep this separate from planned rules
// and from the number of successful follow-up requests in a session.
export type FormattingComparison = {
  items:{
    id:string
    category:"paragraph"|"heading"|"table"|"caption"|"pageSetup"|"footnote"|"reference"
    location:string
    changes:{feature:string,before:string,after:string,source:Rule["source"],detail?:string}[]
  }[]
  checks?:{ruleId:string,status:"changed"|"unchanged"|"unverified"|"unconfirmedOutput"|"inapplicable"}[]
  unverified:number
  unverifiedByFeature?:Record<string,number>
}
