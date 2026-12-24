import { separateTitle } from "./title.ts"
import { contentsRequest, permitsContents } from "./contents.ts"
import { classify } from "./structure.ts"
import { createHash } from "node:crypto"
import {
  CompoundPatch, proseRoles, captionRoles, safeTitleSetting, sectionFeatures, Assignment, Block, Feature, Role, Rule, SourceLocation, StableId, plan,
} from "@academy/core"
import { matchesScope, expandRoleRules, presetRules, resolveRules } from "@academy/instructions"
import { Preset, ProfileId, profileAlias } from "@academy/instructions/catalog"
import { z } from "zod"

const position = z.strictObject({ table: z.int().positive(), row: z.int().positive(), column: z.int().positive() })
const Detail = z.object({
  id: StableId, text: z.string().optional(), numberedList:z.boolean().optional(), style: z.string().optional(), position: position.optional(),
  parentId: StableId.optional(), fields: z.int().nonnegative().optional(), images: z.int().nonnegative().optional(),
})

export type BlockDetail = z.infer<typeof Detail>
type Context = { before: string, after: string }
type Segment = { id: string, text: string, table?: number, row?: number, column?: number }
type Preview = Omit<z.infer<typeof Detail>, "text"> & Segment & { kind: string }

export type AnalysisRequest = Context & (
  | { task: "resolve", blocks: (Segment & { rule: Rule })[] }
  | { task: "structure", blocks: Preview[] }
  | { task: "requirements", blocks: Segment[], active?:string[], preset: z.infer<typeof Preset> }
)
export type TokenUsage = {input:number,cached:number,output:number,writes?:number}
export interface Meter {
  beforeRequest(model:string,bytes:number,maxOutput:number):Promise<void>
  usage(tokens:TokenUsage):void
}
const failures = {
  auth:"OpenAI rejected the server’s API key (401)",
  access:"OpenAI denied access (403). Check project permissions and model access",
  model:"OpenAI could not find the model (404). Check the model name and project access",
  credits:"The OpenAI organization has run out of API credits",
  organization:"The OpenAI organization reached its spending or usage limit",
  project:"The OpenAI project reached its spending limit",
  keyLimit:"The OpenAI API key reached its spending limit",
  quota:"The OpenAI project has insufficient quota. Check billing and spending limits",
  billing:"OpenAI declined the request (429). Check the project’s billing, credits and quota",
  rate:"OpenAI rate limit reached (429). Wait before retrying",
  request:"OpenAI rejected the request (400). Check model and structured output support",
  unavailable:"OpenAI is temporarily unavailable",
  connection:"The server could not connect to OpenAI",
  timeout:"OpenAI request timed out",
  output:"OpenAI returned an incomplete or invalid analysis",
  inventory:"OpenAI returned missing, duplicate or unexpected block IDs. Retry analysis",
  budget:"The configured AI spending limit blocked this request",
  other:"OpenAI analysis failed",
} as const

export class AnalysisFailure extends Error {
  readonly code:keyof typeof failures
  constructor(code:keyof typeof failures) { super(failures[code]); this.code = code }
  get description() { return failures[this.code] }
}

export interface AnalysisProvider {
  readonly model?:string
  readonly version: string
  analyze(request: AnalysisRequest, meter?:Meter): Promise<unknown>
}

export const StructureResponse = z.strictObject({ assignments: z.array(Assignment).max(64) })
export const Decision = z.strictObject({ruleId:StableId.nullable(),reason:z.string().trim().min(1).max(256)})
const Scope = z.enum([...Role.options,"prose","headings","afterHeading"])
const Removal = z.strictObject({id:StableId,target:Scope,feature:Feature})
export const RequirementsResponse = z.strictObject({
  presets:z.array(z.strictObject({id:StableId,name:ProfileId})).max(64).default([]),
  removals:Removal.array().max(256).default([]),
  clearStandard:StableId.array().max(64).default([]),
  proposals: z.array(Removal.extend({value:z.unknown(),inferred:z.boolean().default(false)})).max(256),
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
  previousRoles:Assignment.array().optional(),
  prior: Rule.array().default([]),
  corrections: z.array(Assignment).max(20_000).default([]),
  overrides: z.array(Rule.refine(r => r.source.kind === "override")).max(20_000).default([]),
})
type Parsed = z.infer<typeof Input>
type Roles = z.infer<typeof Assignment>[]
type Patch = z.infer<typeof CompoundPatch> & {target:string,source:Rule["source"],ruleId:string}
type Reading = {
  removals: (Omit<z.infer<typeof Removal>,"id"> & {source:Rule["source"]})[]
  clearStandard:Rule["source"][]
  inferred:Rule[]
  segments:Map<string,string>, patches:Patch[], presets:{name:z.infer<typeof ProfileId>,source:z.infer<typeof SourceLocation>}[], templates: Rule[], warnings: { source: z.infer<typeof SourceLocation>, reason: string }[] }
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
  // Only a standalone student note is shorthand. Guides and contextual prose
  // still need interpretation (e.g. "do not use a preset").
  const notes = input.requirements.filter(r => r.source.kind === "note")
  const scoped: Rule[] = []
  const localTexts = new Map<string,string>()
  const alias = notes.length===1 ? profileAlias(notes[0]!.text) : undefined
  const shorthand = alias ? {name:alias,source:notes[0]!.source} : undefined
  for (const requirement of input.requirements) {
    if (shorthand && requirement === notes[0]) continue
    const { text, source, table, row, column } = requirement
    const key = hash(source)
    if (seen.has(key)) reject()
    seen.add(key)
    // Recognize a complete standalone correction even if the provider would
    // flatten the condition. Mixed instructions still go through analysis.
    const normalized = text.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").replaceAll("ł","l")
    const contents = contentsRequest(normalized)
    if (contents!==undefined) {
      localTexts.set(key,text)
      scoped.push({target:"section",ruleId:key,source,feature:"insertToc",value:contents})
      continue
    }
    const justify = /^(?:justify (?:the )?(?:text|prose|paragraphs)|wyjustuj (?:tekst|akapity)|justowanie (?:tekstu|akapitow))[.!]?$/
    if (source.kind==="note" && justify.test(normalized)) {
      localTexts.set(key,text)
      scoped.push({target:"prose",ruleId:key,source,feature:"alignment",value:"justify"})
      continue
    }
    const noIndent = /^(?:w akapitach|pierwszy akapit|akapit|akapity) po (?:tytulach|naglowkach|tytule|naglowku) (?:nie musi byc|(?:musi byc )?bez) wciecia[.!]?$/
    if (source.kind==="note" && noIndent.test(normalized)) {
      localTexts.set(key,text)
      scoped.push({target:"afterHeading",ruleId:key,source,feature:"firstLineMm",value:0})
      continue
    }
    // Keep source locations server-side even when one PDF page spans many chunks.
    for (let offset = 0; offset < Math.max(1,text.length); offset += 3000) {
      if (blocks.length >= 20_000) throw Error("Analysis limit exceeded")
      const id = "s" + (blocks.length + 1)
      sources.set(id, source)
      blocks.push({ id, text: text.slice(offset,offset+3000),
        ...(table === undefined || row === undefined || column === undefined ? {} : { table, row, column }) })
    }
  }
  return { sources, groups: chunks(blocks), shorthand, scoped, localTexts }
}

function mergeChanges(prior:Rule[], changes:Rule[]) {
  const key = (rule:Rule)=>rule.target+":"+rule.feature
  const effective = new Map(prior.map(r=>[key(r),r]))
  for (const change of changes) {
    const old = effective.get(key(change))
    if (old?.feature==="tableText" && change.feature==="tableText") {
      const value = {...old.value}
      for (const scope of ["all","body","firstColumn","header"] as const) {
        const patch = change.value[scope]
        if (!patch) continue
        if (scope==="all") {
          for (const child of ["body","firstColumn","header"] as const) {
            const inherited = value[child]
            if (!inherited) continue
            const remaining = Object.entries(inherited).filter(([field])=>!(field in patch))
            if (remaining.length) value[child] = Object.fromEntries(remaining)
            else delete value[child]
          }
        }
        value[scope] = {...value[scope],...patch}
      }
      effective.set(key(change),Rule.parse({...change,value}))
    } else effective.set(key(change),change)
  }
  return [...effective.values()]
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
    const pending = load().catch(error => {
      if (cache.get(key) === pending) cache.delete(key)
      if (error instanceof AnalysisFailure) throw error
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
    input.prior = input.prior.filter(r=>r.source.kind!=="preset" || r.source.sourceId!=="title-separation")
    const previews = blocks.map(({id,kind},i) => {
      const detail = details[i]!
      if (detail.id !== id) reject()
      return { ...detail, kind, text: detail.text?.slice(0,256) ?? "", style: detail.style?.slice(0,80) }
    })
    const ids = new Set(blocks.map(b => b.id))
    if (overrides.some(rule => !ids.has(rule.target)) || corrections.some(role => !ids.has(role.id))) reject()
    const structure = chunks(previews)
    const { groups, sources, shorthand, scoped:local, localTexts } = requirements(input)
    const version = ["analysis-v4", this.#provider.version]
    // Header confirmations and protection choices are local, never provider inputs.
    const structureKey = hash([version, documentId, previews,input.previousRoles])
    // Bound context and omit manuscript text, block IDs and source locations.
    const rolesById = new Map(input.previousRoles?.map(a=>[a.id,a.role]))
    const active = [...new Set(input.prior.map(r=>{
      const role = rolesById.get(r.target)
      const origin = r.source.kind==="preset" ? r.source.sourceId : "explicit"
      return [origin,role==="body" ? "mainText" : role ?? "document",r.feature].join("/")
    }))].sort().slice(0,256)
    const requirementsKey = hash([version, preset, input.requirements, active])

    const roles = this.#memo(this.#roles, structureKey, async () => {
      if (input.previousRoles) {
        validateRoles(input,input.previousRoles)
        return input.previousRoles
      }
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
      const result: Reading = { segments:new Map(),removals:[],clearStandard:[],inferred:[],patches:[],presets:[], templates: [...local], warnings: [] }
      if (shorthand) result.presets.push(shorthand)
      for (const group of groups) {
        const response = RequirementsResponse.parse(await this.#ask({task:"requirements", preset, active, ...group}))
        const ids = new Set(group.blocks.map(b => b.id))
        const visited = new Set<string>()
        const seen = new Set<string>()
        for (const {id,name} of response.presets) {
          if (!ids.has(id) || visited.has(id)) reject()
          visited.add(id)
          result.presets.push({name,source:sources.get(id)!})
        }
        for (const id of response.clearStandard) {
          if (!ids.has(id) || visited.has(id)) reject()
          visited.add(id)
          result.clearStandard.push(sources.get(id)!)
        }
        for (const proposal of [...response.removals.map(r=>({...r,remove:true})),...response.proposals]) {
          const {id,target,feature} = proposal
          if (target==="afterHeading" && feature!=="firstLineMm") reject()
          const tableProperty = ["tableBorders","tableText","repeatHeader","clearHeaderShading"].includes(feature)
          if (tableProperty !== (target === "dataTable") || sectionFeatures.has(feature) !== (target === "section") ||
              ["layoutTable","figure"].includes(target)) reject()
          const key = hash([id, target, feature])
          if (!ids.has(id) || seen.has(key) || target === "unknown") reject()
          seen.add(key)
          visited.add(id)
          const source = sources.get(id)!
          if (feature==="insertToc" && (!("remove" in proposal) && proposal.inferred ||
              !permitsContents(group.blocks.find(b=>b.id===id)!.text,!("remove" in proposal) && proposal.value===true))) {
            result.warnings.push({source,reason:"Please specify whether to add a table of contents."})
            continue
          }
          if (feature === "captionParts" && !captionRoles.has(target)) reject()
          if ("remove" in proposal) {
            if (feature === "headingLevel" && target !== "headings" && !/^heading[123]$/.test(target)) reject()
            result.removals.push({source,target,feature})
            continue
          }
          const {value,inferred} = proposal
          if (feature === "headingLevel" && target !== "heading" + value) reject()
          const ruleId = hash([requirementsKey,key])
          result.segments.set(ruleId,id)
          const rule = Rule.safeParse({ruleId,source,target,feature,value})
          if (inferred) result.inferred.push(rule.success ? rule.data : reject())
          else if (rule.success) result.templates.push(rule.data)
          else {
            const patch = CompoundPatch.parse({feature,value})
            result.patches.push({ruleId,source,target,...patch})
          }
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
    const [model, readingResult] = structuredClone(await Promise.all([roles,reading]))
    this.#active()
    const {segments,patches,...extracted} = readingResult
    if (new Set(corrections.map(a=>a.id)).size!==corrections.length) reject()
    const {classification,assignments,numberedChapters,titlePage} = classify(blocks,details,model,corrections,!!input.previousRoles)
    validateRoles(input,assignments)
    // Refuse a pathological Cartesian expansion before allocating per-target copies.
    const counts = new Map<string,number>()
    for (const {role} of assignments) counts.set(role, (counts.get(role) ?? 0) + 1)
    const proposals = [...extracted.templates,...patches,...extracted.inferred,...extracted.removals]
    counts.set("caption",[...captionRoles].reduce((n,r)=>n+(counts.get(r) ?? 0),0))
    counts.set("prose",assignments.filter(a=>proseRoles.has(a.role)).length)
    counts.set("afterHeading",counts.get("prose")!)
    counts.set("headings",assignments.filter(a=>/^heading[123]$/.test(a.role)).length)
    if (blocks.length * proposals.length > 5_000_000 ||
        proposals.reduce((sum,t) => sum + (counts.get(t.target) ?? 0), 0) > 200_000)
      throw Error("Analysis limit exceeded")
    const origins = new Map<string,Rule>()
    const incomplete = new Set<Patch>()
    const key = (rule:Rule)=>rule.target+":"+rule.feature
    const afterHeading = new Set<string>()
    let follows = false
    for (const [i,{id,role}] of assignments.entries()) {
      const block = blocks[i]!
      if (block.kind==="paragraph" && !block.protected && details[i]!.text?.trim()==="" &&
          !details[i]!.images && !details[i]!.fields) continue
      if (follows && proseRoles.has(role)) afterHeading.add(id)
      follows = !block.protected && /^heading[123]$/.test(role)
    }
    const names = new Set(extracted.presets.map(p=>p.name))
    const infer = extracted.inferred.length>0
    const clear = extracted.clearStandard.length>0
    if (Number(clear)+Number(infer)+Number(names.size>0)>1) reject()
    const standard = names.size>1 || infer || clear ? "custom" : extracted.presets[0]?.name ?? preset
    if (names.size>1) extracted.warnings.push({source:extracted.presets[0]!.source,
      reason:"Conflicting formatting standards. No new standard applied."})
    else if (preset!=="custom" && standard!==preset && extracted.presets.length) extracted.warnings.push({source:extracted.presets[0]!.source,
      reason:"The requested standard overrides the selected base."})
    const defaults = presetRules(standard,blocks,assignments,undefined,numberedChapters)
    if (infer) {
      // Preserve source provenance in inferred templates. Expanded defaults are
      // replaceable on the next style switch, just like catalog defaults.
      const expanded = expandRoleRules(extracted.inferred,blocks,assignments,
        {origins,patches:[],prior:[],incomplete,afterHeading})
      if (!expanded.rules.length) reject()
      defaults.rules = expanded.rules.map(r=>({...r,source:{kind:"preset",sourceId:"inferred",version:"v1"}}))
      defaults.skipped = expanded.skipped
      defaults.unmatched = expanded.unmatched
    }
    const replaceStandard = standard!=="custom" || infer || clear
    const assigned = new Map(assignments.map(a=>[a.id,a.role]))
    const removed:string[] = []
    const removals = new Map<string,typeof extracted.removals>()
    const matched = new Set<typeof extracted.removals[number]>()
    for (const removal of extracted.removals) {
      const group = removals.get(removal.feature) ?? []
      group.push(removal)
      removals.set(removal.feature,group)
    }
    function keep(rule:Rule) {
      let remove = false
      for (const request of removals.get(rule.feature) ?? []) {
        if (matchesScope(request.target,assigned.get(rule.target)!,afterHeading.has(rule.target))) {
          matched.add(request)
          remove = true
        }
      }
      if (remove) removed.push(rule.ruleId)
      return !remove
    }
    // Older active revisions can have ordinary prose or data-table rules
    // targeting what we now recognize as the cover. Rebuild from the original.
    const coverSections = new Set(blocks.filter(b=>assigned.get(b.id)==="titlePage").map(b=>b.sectionId))
    const retained = input.prior.filter(r=>{
      if (titlePage.status!=="none" && (assigned.get(r.target)==="titlePage" || assigned.get(r.target)==="layoutTable" ||
          titlePage.status==="review" && titlePage.opening?.id===r.target ||
          coverSections.has(r.target) && !safeTitleSetting(r))) return false
      if (!replaceStandard || r.source.kind!=="preset") return keep(r)
      if (clear) removed.push(r.ruleId)
      return false
    })
    defaults.rules = defaults.rules.filter(keep)
    for (const request of extracted.removals) {
      if (!matched.has(request)) extracted.warnings.push({source:request.source,reason:"No matching rule to remove"})
    }
    const explicit = new Set(retained.filter(r=>r.source.kind!=="preset").map(key))
    const base = defaults.rules.filter(r=>!explicit.has(key(r)))
    const prior = [...base,...retained]
    const scoped = expandRoleRules(extracted.templates,blocks,assignments,{origins,patches,prior,incomplete,afterHeading})
    for (const patch of incomplete) {
      extracted.warnings.push({source:patch.source,reason:"No complete prior setting for this target"})
    }
    // A named section or heading level takes precedence over a group in the same request.
    const group = (rule:Rule)=>["prose","headings"].includes(origins.get(rule.ruleId)!.target)
    const specific = new Set(scoped.rules.filter(r=>!group(r)).map(key))
    const superseded = scoped.rules.filter(r=>group(r) && specific.has(key(r)))
    const resolution = resolveRules([...base,...scoped.rules.filter(r=>!group(r) || !specific.has(key(r))),...overrides])
    resolution.overridden.push(...superseded)
    const pending = new Map(resolution.pending.map(r=>[r.ruleId,r]))
    const texts = new Map(groups.flatMap(g=>g.blocks.map(b=>[b.id,b.text] as const)))
    const decisions = []
    const choices = new Map<string,z.infer<typeof Decision>>()
    for (const conflict of resolution.conflicts) {
      const candidates = conflict.ruleIds.map(id=>pending.get(id)!)
      const templates = candidates.map(r=>origins.get(r.ruleId) ?? reject())
      // Resolve equivalent conflicts once for all occurrences of the same role.
      const key = templates.map(t=>hash(t)).sort().join(":")
      let choice = choices.get(key)
      if (!choice) {
        const options = templates.map(rule=>({id:rule.ruleId,rule,text:localTexts.get(rule.ruleId) ?? texts.get(segments.get(rule.ruleId)!)!}))
        choice = options.length>256 || Buffer.byteLength(JSON.stringify(options))>400_000 || choices.size>=320
          ? {ruleId:null,reason:"Conflict exceeds analysis limit"}
          : Decision.parse(await this.#ask({task:"resolve",blocks:options,before:"",after:""}))
        choices.set(key,choice)
      }
      const selected = candidates[templates.findIndex(t=>t.ruleId===choice.ruleId)]
      if (choice.ruleId!==null && !selected) reject()
      if (selected) resolution.rules.push(selected)
      else extracted.warnings.push({source:candidates[0]!.source,reason:choice.reason})
      decisions.push({target:conflict.target,feature:conflict.feature,candidates,
        ruleId:selected?.ruleId ?? null,reason:choice.reason})
    }
    // Keep untouched cell scopes when a guide overrides part of table text.
    const changedTables = new Set(resolution.rules.filter(r=>r.feature==="tableText" && r.source.kind!=="preset")
      .map(r=>r.target))
    const tableDefaults = base.filter(r=>r.feature==="tableText" && changedTables.has(r.target))
    let rules = separateTitle(titlePage,mergeChanges([...tableDefaults,...retained],resolution.rules))
    const insert = rules.find(r=>r.feature==="insertToc" && r.value)
    if (insert) {
      // Insertion owns its refresh. An explicit opt-out must not be overridden.
      if (rules.some(r=>r.feature==="refreshToc" && !r.value)) {
        extracted.warnings.push({source:insert.source,reason:"Adding a table of contents requires field updates. Check your refresh settings."})
        rules = rules.filter(r=>r!==insert && r.feature!=="refreshToc")
      } else rules = rules.filter(r=>r.feature!=="refreshToc")
    }
    return { titleStatus:titlePage.status, documentId, structureKey, requirementsKey, model, corrections, assignments, classification,
      ...extracted, ...resolution, replaceStandard, removed, applied:resolution.rules.length+removed.length, rules, decisions, conflicts:[], pending:[],
      skipped: [...defaults.skipped,...scoped.skipped],
      standard:defaults.review, unmatched:[...scoped.unmatched,...(infer ? defaults.unmatched : [])], unsupported: defaults.unsupported }
  }
}
