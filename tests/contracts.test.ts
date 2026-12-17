import { expect, test } from "vitest"
import { Operation, plan, RevisionState, Rule, SourceLocation } from "@academy/core"

const source = { kind: "guide", sourceId: "guide-2", page: 7, blockId: "line-5" }
const spacing = { source, ruleId: "r1", target: "p1", feature: "spaceAfterPt", value: 0 }
const keep = { ...spacing, ruleId: "r2", feature: "keepWithNext", value: false }
const borders = {
  source, ruleId: "r3", target: "t1", feature: "tableBorders",
  value: { top: "single", bottom: "single", left: "none", right: "none",
    insideHorizontal: "none", insideVertical: "none", headerBottom: "single" },
}
const paragraph = { id: "p1", kind: "paragraph", protected: false }
const table = { id: "t1", kind: "table", protected: false, confirmedHeader: true }
const body = { id: "p1", role: "body" }
const data = { id: "t1", role: "dataTable" }
const input = {
  schemaVersion: 1, documentId: "original-1", blocks: [paragraph, table],
  assignments: [body, data], capabilities: { spaceAfterPt: true, keepWithNext: true, tableBorders: true },
  rules: [borders, spacing, keep], conflicts: [],
}

test("T02 preserves false and zero, leaving absent properties alone", () => {
  const ops = plan(input)
  expect(ops.map(op => Operation.parse(op).rule)).toEqual([keep, spacing, borders])
  expect(ops.every(op => op.documentId === input.documentId)).toBe(true)
  expect(plan({ ...input, rules: [] })).toEqual([])
})

test("T07 ordering is independent of provider, block and rule order", () => {
  const reversed = { ...input, blocks: [table, paragraph], assignments: [data, body],
    rules: [spacing, keep, borders] }
  expect(JSON.stringify(plan(reversed))).toBe(JSON.stringify(plan(input)))
  expect(input.rules[0]).toBe(borders)
})

test.each<[string, Record<string, unknown>]>([
  ["missing assignment", { assignments: [body] }],
  ["duplicate assignment", { assignments: [body, body] }],
  ["foreign assignment", { assignments: [body, { ...data, id: "t2" }] }],
  ["duplicate inventory", { blocks: [paragraph, paragraph] }],
  ["wrong role", { assignments: [body, { ...data, role: "heading1" }] }],
  ["invented role", { assignments: [body, { ...data, role: "special" }] }],
  ["uncertain target", { assignments: [{ ...body, role: "unknown" }, data] }],
  ["layout table", { assignments: [body, { ...data, role: "layoutTable" }] }],
  ["title page", { assignments: [{ ...body, role: "titlePage" }, data] }],
  ["protected block", { blocks: [{ ...paragraph, protected: true }, table] }],
  ["unconfirmed header", { blocks: [paragraph, { ...table, confirmedHeader: false }] }],
  ["foreign target", { rules: [spacing, { ...keep, target: "other" }] }],
  ["text on table", { rules: [{ ...spacing, target: "t1" }] }],
  ["borders on paragraph", { rules: [{ ...borders, target: "p1" }] }],
  ["missing capability", { capabilities: {} }],
  ["disabled capability", { capabilities: { ...input.capabilities, keepWithNext: false } }],
  ["unknown capability", { capabilities: { ...input.capabilities, execute: true } }],
  ["duplicate rule ID", { rules: [spacing, { ...keep, ruleId: spacing.ruleId }] }],
  ["duplicate property", { rules: [spacing, { ...spacing, ruleId: "r4", value: 4 }] }],
  ["pending review", { conflicts: [{ target: "p1", feature: "spaceAfterPt", ruleIds: ["r1","r4"] }] }],
  ["extra instruction", { rawXml: "<w:p/>" }],
  ["unsupported version", { schemaVersion: 2 }],
])("rejects %s without emitting partial operations", (_, change) => {
  expect(() => plan({ ...input, ...change })).toThrow()
})

test("invalid sources, values, operations and states fail closed", () => {
  for (const change of [{ value: -1 }, { value: null }, { value: undefined }, { value: "0" },
    { value: Infinity }, { feature: "execute" }, { target: "../file" }, { xml: "<w:t/>" }]) {
    expect(Rule.safeParse({ ...spacing, ...change }).success).toBe(false)
  }
  expect(SourceLocation.safeParse({ ...source, page: 0 }).success).toBe(false)
  expect(Operation.safeParse({ ...plan(input)[0], type: "writeXML" }).success).toBe(false)
  expect(RevisionState.safeParse("PUBLISHED").success).toBe(false)
  expect(RevisionState.parse("READY")).toBe("READY")
})

test("unknown roles are valid and untouched when untargeted", () => {
  expect(plan({ ...input, assignments: [{ ...body, role: "unknown" }, data], rules: [borders] }))
    .toHaveLength(1)
})

test("the documented operation is valid for the current schema", async () => {
  const { readFile } = await import("node:fs/promises")
  const text = await readFile(new URL("../docs/ARCHITECTURE.md", import.meta.url), "utf8")
  const example = text.split("### Example operation")[1]!.split("```json")[1]!.split("```")[0]!
  expect(Operation.parse(JSON.parse(example)).rule.feature).toBe("tableBorders")
})
