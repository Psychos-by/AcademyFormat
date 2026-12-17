import { createHash } from "node:crypto"
import {
  captionRoles, sectionFeatures, Assignment, Block, Feature, Role, Rule, SourceLocation, StableId, plan,
} from "@academy/core"
import { expandRoleRules, presetRules, resolveRules } from "@academy/instructions"
import { z } from "zod"

const position = z.strictObject({ table: z.int().positive(), row: z.int().positive(), column: z.int().positive() })
const Detail = z.object({
  id: StableId, text: z.string().optional(), style: z.string().optional(), position: position.optional(),
  parentId: StableId.optional(), fields: z.int().nonnegative().optional(), images: z.int().nonnegative().optional(),
})
const Preset = z.enum(["custom", "apa7", "apa7-pl"])
type Context = { before: string, after: string }
type Segment = { id: string, text: string, table?: number, row?: number, column?: number }
type Preview = Omit<z.infer<typeof Detail>, "text"> & Segment & { kind: string }

export type AnalysisRequest = Context & (
  | { task: "structure", blocks: Preview[] }
  | { task: "requirements", blocks: Segment[], preset: z.infer<typeof Preset> }
)
export interface AnalysisProvider {
  readonly version: string
  analyze(request: AnalysisRequest): Promise<unknown>
}

export const StructureResponse = z.strictObject({ assignments: z.array(Assignment).max(64) })
export const RequirementsResponse = z.strictObject({
  proposals: z.array(z.strictObject({ id: StableId, target: Role, feature: Feature, value: z.unknown() })).max(256),
  warnings: z.array(z.strictObject({ id: StableId, reason: z.string().trim().min(1).max(256) })).max(128),
})

const Requirement = z.object({
  text: z.string().max(1_000_000),
  source: SourceLocation.refine(s => s.kind === "guide" || s.kind === "note"),
  table: z.int().positive().optional(), row: z.int().positive().optional(), column: z.int().positive().optional(),
})
const Input = z.object({
  documentId: StableId,
  blocks: z.array(Block).min(1).max(20_000),
  details: z.array(Detail).max(20_000),
  requirements: z.array(Requirement).max(20_000).default([]),
  preset: Preset.default("custom"),
  corrections: z.array(Assignment).max(20_000).default([]),
  overrides: z.array(Rule.refine(r => r.source.kind === "override")).max(20_000).default([]),
})
type Parsed = z.infer<typeof Input>
type Roles = z.infer<typeof Assignment>[]
type Reading = { templates: Rule[], warnings: { source: z.infer<typeof SourceLocation>, reason: string }[] }
const hash = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex")
const reject = (): never => { throw Error("Invalid analysis") }

function chunks<T extends Segment>(blocks: T[]) {
  const groups: {blocks: T[], before: string, after: string}[] = []
  let i = 0
  while (i < blocks.length) {
    if (groups.length >= 320) throw Error("Analysis limit exceeded")
    const start = i
    let size = 0
    while (i < blocks.length && i - start < 64) {
      const length = Buffer.byteLength(JSON.stringify(blocks[i]!))
      if (size + length > 24_000) break
      size += length
      i++
    }
    if (i === start) throw Error("Analysis limit exceeded")
    groups.push({
      blocks: blocks.slice(start,i),
      before: blocks[start - 1]?.text.slice(-120) ?? "",
      after: blocks[i]?.text.slice(0,120) ?? "",
    })
  }
  return groups
}

function validateRoles(input: Parsed, assignments: Roles) {
  plan({ schemaVersion: 1, documentId: input.documentId, blocks: input.blocks,
    assignments, capabilities: {}, conflicts: [], rules: [] })
}

function requirements(input: Parsed) {
  const sources = new Map<string,z.infer<typeof SourceLocation>>()
  const seen = new Set<string>()
  const blocks: Segment[] = []
  for (const { text, source, table, row, column } of input.requirements) {
    const key = hash(source)
    if (seen.has(key)) reject()
    seen.add(key)
    // Keep source locations server-side even when one PDF page spans many chunks.
    for (let offset = 0; offset < Math.max(1,text.length); offset += 3000) {
      if (blocks.length >= 20_000) throw Error("Analysis limit exceeded")
      const id = "s" + (blocks.length + 1)
      sources.set(id, source)
      blocks.push({ id, text: text.slice(offset,offset+3000),
        ...(table === undefined || row === undefined || column === undefined ? {} : { table, row, column }) })
    }
  }
  return { sources, groups: chunks(blocks) }
}

// Own one instance per authorized session. Dispose it on deletion or expiry.
export class AnalysisSession {
  readonly #provider: AnalysisProvider
  readonly #roles = new Map<string,Promise<Roles>>()
  readonly #readings = new Map<string,Promise<Reading>>()
  #closed = false

  constructor(provider: AnalysisProvider) {
    this.#provider = provider
  }

  dispose() {
    this.#closed = true
    this.#roles.clear()
    this.#readings.clear()
  }

  #active() {
    if (this.#closed) throw Error("Analysis session closed")
  }

  async #ask(request: AnalysisRequest) {
    this.#active()
    const result = await this.#provider.analyze(structuredClone(request))
    this.#active()
    return result
  }

  #memo<T>(cache: Map<string,Promise<T>>, key: string, load: () => Promise<T>) {
    const hit = cache.get(key)
    if (hit) return hit
    if (cache.size >= 32) cache.delete(cache.keys().next().value!)
    const pending = load().catch(() => {
      if (cache.get(key) === pending) cache.delete(key)
      throw Error("Analysis failed")
    })
    cache.set(key, pending)
    return pending
  }

  async analyze(raw: unknown) {
    this.#active()
    const parsed = Input.safeParse(raw)
    const input = parsed.success ? parsed.data : reject()
    const { blocks, details, documentId, preset, corrections, overrides } = input
    if (details.length !== blocks.length || new Set(blocks.map(b => b.id)).size !== blocks.length) reject()
    const previews = blocks.map(({id,kind},i) => {
      const detail = details[i]!
      if (detail.id !== id) reject()
      return { ...detail, kind, text: detail.text?.slice(0,256) ?? "", style: detail.style?.slice(0,80) }
    })
    const ids = new Set(blocks.map(b => b.id))
    if (overrides.some(rule => !ids.has(rule.target)) || corrections.some(role => !ids.has(role.id))) reject()
    const structure = chunks(previews)
    const { groups, sources } = requirements(input)
    const version = ["analysis-v2", this.#provider.version]
    // Header confirmations and protection choices are local, never provider inputs.
    const structureKey = hash([version, documentId, previews])
    const requirementsKey = hash([version, preset, input.requirements])

    const roles = this.#memo(this.#roles, structureKey, async () => {
      const assignments: Roles = []
      for (const group of structure) {
        const response = StructureResponse.parse(await this.#ask({task:"structure", ...group}))
        const byId = new Map(response.assignments.map(a => [a.id,a]))
        if (byId.size !== group.blocks.length || byId.size !== response.assignments.length) reject()
        for (const {id} of group.blocks) assignments.push(byId.get(id) ?? reject())
      }
      validateRoles(input, assignments)
      return assignments
    })
    const reading = this.#memo(this.#readings, requirementsKey, async () => {
      const result: Reading = { templates: [], warnings: [] }
      for (const group of groups) {
        const response = RequirementsResponse.parse(await this.#ask({task:"requirements", preset, ...group}))
        const ids = new Set(group.blocks.map(b => b.id))
        const visited = new Set<string>()
        const seen = new Set<string>()
        for (const {id, target, feature, value} of response.proposals) {
          const tableProperty = ["tableBorders","tableText","repeatHeader"].includes(feature)
          if (tableProperty !== (target === "dataTable") || sectionFeatures.has(feature) !== (target === "section") ||
              ["layoutTable","figure"].includes(target)) reject()
          const key = hash([id, target, feature])
          if (!ids.has(id) || seen.has(key) || target === "unknown") reject()
          seen.add(key)
          visited.add(id)
          const source = sources.get(id)!
          if (feature === "captionParts" && !captionRoles.has(target)) reject()
          if (feature === "headingLevel" && target !== "heading" + value) reject()
          result.templates.push(Rule.parse({ ruleId: hash([requirementsKey,key]), source, target, feature, value }))
        }
        for (const {id, reason} of response.warnings) {
          if (!ids.has(id) || seen.has(id)) reject()
          visited.add(id)
          seen.add(id)
          result.warnings.push({source:sources.get(id)!, reason})
        }
        if (visited.size !== ids.size) reject()
      }
      return result
    })
    const [model, extracted] = structuredClone(await Promise.all([roles,reading]))
    this.#active()
    const corrected = new Map(corrections.map(a => [a.id,a]))
    if (corrected.size !== corrections.length) reject()
    const assignments = model.map(a => {
      const assignment = corrected.get(a.id) ?? { ...a }
      corrected.delete(a.id)
      return assignment
    })
    if (corrected.size) reject()
    validateRoles(input,assignments)
    // Refuse a pathological Cartesian expansion before allocating per-target copies.
    const counts = new Map<string,number>()
    for (const {role} of assignments) counts.set(role, (counts.get(role) ?? 0) + 1)
    if (blocks.length * extracted.templates.length > 5_000_000 ||
        extracted.templates.reduce((sum,t) => sum + (counts.get(t.target) ?? 0), 0) > 200_000)
      throw Error("Analysis limit exceeded")
    const scoped = expandRoleRules(extracted.templates,blocks,assignments)
    const defaults = presetRules(preset,blocks,assignments)
    const resolution = resolveRules([...defaults.rules,...scoped.rules,...overrides])
    return { documentId, structureKey, requirementsKey, model, corrections, assignments,
      ...extracted, ...resolution, skipped: [...defaults.skipped,...scoped.skipped],
      unmatched: [...defaults.unmatched,...scoped.unmatched], unsupported: defaults.unsupported }
  }
}
