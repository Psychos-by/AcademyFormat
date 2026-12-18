import { expect, test } from "vitest"
import { docxCapabilities } from "@academy/docx"
import { plan } from "@academy/core"
import { presetRules } from "../packages/instructions/src/presets.ts"
import { expandRoleRules, resolveRules } from "../packages/instructions/src/resolve.ts"

const blocks = [
  ...["h1", "h2", "h3", "title", "p"].map(id => ({ id, kind: "paragraph", protected: id === "title" })),
  { id: "data", kind: "table", protected: false, confirmedHeader: true },
  { id: "unclear", kind: "table", protected: false },
  { id: "layout", kind: "table", protected: false },
]
const assignments = ["heading1", "heading2", "heading3", "heading1", "body", "dataTable",
  "dataTable", "layoutTable"].map((role, i) => ({ id: blocks[i]!.id, role }))
const inventory = {
  schemaVersion: 1, documentId: "doc1", blocks, assignments,
  capabilities:docxCapabilities,
}

test.each(["apa7", "apa7-pl"] as const)("T06 %s verified heading and table examples", name => {
  const result = presetRules(name, blocks, assignments, "pl-PL")
  expect(result.language).toBe("pl-PL")
  expect(result.unsupported).toContain("citationConversion")
  expect(result.sources[0]).toContain(name === "apa7" ? "apastyle.apa.org" : "apa7.liberilibri.pl")
  for (const rule of result.rules) {
    expect(rule.source).toEqual({ kind: "preset", sourceId: name, version: "v2" })
  }
  expect(new Set(result.skipped.map(item => item.target))).toEqual(new Set(["title","unclear"]))
  const ops = plan({ ...inventory, rules: result.rules, conflicts: [] })
  expect(ops.map(({ rule }) => [rule.target, rule.feature, rule.value])).toEqual(expect.arrayContaining([
    ["data", "tableBorders", { top: "single", bottom: "single", headerBottom: "single",
      insideHorizontal: "none", insideVertical: "none", left: "none", right: "none" }],
    ["h1", "alignment", "center"], ["h1", "bold", true],
    ["h2", "alignment", "left"], ["h2", "bold", true],
    ["h3", "alignment", "left"], ["h3", "bold", true], ["h3", "italic", true],
    ["p","firstLineMm",12.7], ["p","lineSpacing",{mode:"multiple",value:2}],
    ["p","fontSizePt",12], ["p","alignment","left"],
  ]))
})

test("custom preserves all properties by default", () => {
  expect(presetRules("custom", blocks, assignments).rules).toEqual([])
})

const guide = { ruleId: "a", source: { kind: "guide", sourceId: "pdf", blockId: "b2", page: 2 },
  feature: "bold", target: "h1", value: false }
const other = { ...guide, ruleId: "b", source: { kind: "guide", sourceId: "docx", blockId: "cell1" }, value: true }
const note = { ...other, ruleId: "c", source: { kind: "note", sourceId: "notes", line: 2 } }
const override = { ...guide, ruleId: "d", source: { kind: "override", sourceId: "review" } }

test("T06 guides outrank presets, disagreeing guides and conflicting notes require review", () => {
  const preset = presetRules("apa7-pl", blocks, assignments).rules.find(r => r.feature === "bold" && r.target === "h1")!
  expect(resolveRules([guide, preset])).toMatchObject({ rules: [guide], overridden: [preset] })
  for (const candidate of [other, note]) {
    const unresolved = resolveRules([guide, candidate, preset])
    expect(unresolved).toEqual(resolveRules([preset, candidate, guide]))
    expect(unresolved.pending).toEqual([guide, candidate])
    expect(unresolved.rules).toEqual([])
    expect(unresolved.conflicts).toEqual([{ target: "h1", feature: "bold", ruleIds: ["a", candidate.ruleId] }])
    expect(() => plan({ ...inventory, rules: unresolved.rules, conflicts: unresolved.conflicts })).toThrow()
    const resolved = resolveRules([candidate, override, preset, guide])
    expect(resolved.rules).toEqual([override])
    expect(resolved.overridden).toEqual([guide, candidate, preset])
    expect(resolved.conflicts).toEqual([])
  }
})

test("ambiguous overrides require review and equivalent proposals retain provenance", () => {
  const repeated = { ...other, value: false }
  expect(resolveRules([guide, repeated])).toMatchObject({ rules: [guide], duplicates: [repeated] })
  expect(resolveRules([override, { ...override, ruleId: "e", value: true }]).conflicts).toHaveLength(1)
  expect(() => resolveRules([guide, guide])).toThrow()
  expect(() => resolveRules([{ ...guide, feature: "rawXML" }])).toThrow()
})

test("role expansion preserves source locations, protected targets and zero values", () => {
  const proposal = { ...guide, target: "heading1", feature: "spaceAfterPt", value: 0 }
  const expanded = expandRoleRules([proposal], blocks, assignments)
  expect(expanded.rules).toHaveLength(1)
  expect(expanded.rules[0]).toMatchObject({ target: "h1", source: guide.source, value: 0 })
  expect(expanded.skipped).toEqual([{ target: "title", ruleId: "a", reason: "protected" }])
  expect(() => expandRoleRules([proposal], blocks, assignments.slice(1))).toThrow()
})

test.each(["apa7","apa7-pl"] as const)("T06 %s page, references and manual review",id=>{
  const roles = ["section","abstract","keywords","quote","list","bibliography","footnote","figureCaption"]
  const assignments = roles.map(role=>({id:role,role}))
  const blocks = roles.map(id=>({id,kind:["footnote","section"].includes(id)?id:"paragraph",protected:false}))
  const result = presetRules(id,blocks,assignments)
  const ops = plan({...inventory,blocks,assignments,rules:result.rules,conflicts:[]})
  const value = (target:string,feature:string)=>ops.find(o=>o.rule.target===target && o.rule.feature===feature)?.rule.value
  for (const side of ["Top","Bottom","Left","Right"])
    expect(value("section","margin"+side+"Mm")).toBe(id==="apa7"?25.4:25)
  expect(value("section","paperSize")).toBe(id==="apa7"?"Letter":undefined)
  expect(value("section","pageNumbering")).toBeUndefined()
  expect(value("abstract","firstLineMm")).toBe(0)
  expect(value("keywords","firstLineMm")).toBe(12.7)
  expect(value("quote","leftIndentMm")).toBe(12.7)
  expect(value("bibliography","leftIndentMm")).toBe(12.7)
  expect(value("bibliography","firstLineMm")).toBe(-12.7)
  expect(value("footnote","lineSpacing")).toEqual(id==="apa7-pl"?{mode:"multiple",value:2}:undefined)
  for(const role of ["list","figureCaption"]) expect(value(role,"lineSpacing")).toEqual({mode:"multiple",value:2})
  const checks = Object.values(result.review!.checks).flat().join(" ")
  expect(checks).toContain(id==="apa7"?"et al.":"i in.")
  expect(checks).toContain("upper-right header")
})
