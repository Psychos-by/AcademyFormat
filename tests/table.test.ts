import { expect, test } from "vitest"
import { Operation, plan, type Rule } from "@academy/core"
import { openManuscript, tableCapabilities } from "@academy/docx"
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { inspect } from "./comparison.ts"
import { fixture } from "./fixtures/docx.ts"

const input = fixture("B")
const source = {kind:"override",sourceId:"student"} as const
const minimal = {top:"single",bottom:"single",headerBottom:"single",left:"none",right:"none",
  insideHorizontal:"none",insideVertical:"none"} as const
const border = (target: string, value: unknown, ruleId = "edges") =>
  ({target,source,feature:"tableBorders",value,ruleId})
const uniform = (style:string) => Object.fromEntries(Object.keys(minimal).map(k => [k,style]))
type Book = Awaited<ReturnType<typeof openManuscript>>
function operations(m: Book, rules: unknown[], role = "dataTable") {
  return plan({schemaVersion:1,documentId:m.documentId,blocks:m.blocks,capabilities:tableCapabilities,
    assignments:m.blocks.map(b => ({id:b.id,role:b.kind === "table" ? role : b.kind === "cell" ? "cell" : "unknown"})),
    rules, conflicts:[]})
}
const tables = (bytes:Uint8Array) => Array.from(inspect(bytes).doc.getElementsByTagName("w:tbl"))
const patch = (bytes: Uint8Array, from:string, to:string) => {
  const pkg = unzipSync(bytes)
  const xml = strFromU8(pkg["word/document.xml"]!)
  expect(xml).toContain(from)
  pkg["word/document.xml"] = strToU8(xml.replace(from,to))
  return zipSync(pkg)
}

test.each(["grid","none","minimal"])("T03 %s direct table and opposing cell edges", async mode => {
  const styled = patch(input,"<w:tblPr>",'<w:tblPr><w:tblStyle w:val="TableGrid"/>')
  const m = await openManuscript(styled)
  const target = m.blocks.find(b => b.kind === "table")!.id
  const lines = mode === "grid" ? "single" : "nil"
  const ops = operations(m,[border(target,mode === "minimal" ? minimal : uniform(mode === "grid" ? "single" : "none"))])
  const result = await m.revise(ops)
  const [first,...rest] = tables(result)
  expect(rest.map(t => t.toString())).toEqual(tables(styled).slice(1).map(t => t.toString()))
  expect(inspect(result).protectedContent).toEqual(inspect(styled).protectedContent)
  const grid = first!.getElementsByTagName("w:tblBorders")[0]!
  for (const edge of ["left","right","top","bottom","insideH","insideV"]) {
    expect(grid.getElementsByTagName("w:"+edge)[0]!.getAttribute("w:val"))
      .toBe(mode === "minimal" && ["top","bottom"].includes(edge) ? "single" : lines)
  }
  const cells = Array.from(first!.getElementsByTagName("w:tcBorders"))
  expect(cells).toHaveLength(9)
  cells.forEach((edges,i) => {
    const expected = mode === "minimal"
      ? [i < 6 ? "single":"nil","nil",i < 3 || i >= 6 ? "single":"nil","nil"]
      : Array(4).fill(lines)
    expect(["top","left","bottom","right"].map(s => edges.getElementsByTagName("w:"+s)[0]!.getAttribute("w:val")))
      .toEqual(expected)
  })
  await expect(m.validate(patch(result,"12,50","12,51"),ops)).rejects.toThrow()
})

test("T03 cell override and explicitly confirmed header, no invented rows",async () => {
  const original = await openManuscript(input)
  const id = original.blocks.filter(b => b.kind === "table")[1]!.id
  expect(() => operations(original,[border(id,minimal)])).toThrow("Unconfirmed")
  const cleared = await original.revise(operations(original,[border(id,uniform("none"))]))
  expect(tables(cleared)[1]!.getElementsByTagName("w:tblHeader")).toHaveLength(0)
  expect(tables(cleared)[1]!.getElementsByTagName("w:tcBorders")[0]!.getElementsByTagName("w:right")[0]!
    .getAttribute("w:val")).toBe("nil")
  const m = await openManuscript(input,[id])
  const ops = operations(m,[{source,target:id,feature:"repeatHeader",value:true,ruleId:"h"}])
  expect(tables(await m.revise(ops))[1]!.getElementsByTagName("w:tblHeader")).toHaveLength(1)
})

test("T03 table text, header precedence, individual overrides and retained emphasis",async () => {
  const m = await openManuscript(input)
  const target = m.blocks.find(b => b.kind === "table")!.id
  const cells = m.blocks.filter(b => b.tableId === target)
  const text: Rule = {source,target,ruleId:"text",feature:"tableText",value:{
    all:{fontFamily:"Arial",fontSizePt:11,spaceAfterPt:0,spaceBeforePt:3,lineSpacing:{mode:"multiple",value:1.5}},
    header:{alignment:"center",fontSizePt:12},firstColumn:{alignment:"left"},body:{alignment:"center"},
  }}
  const override = {source,target:cells[8]!.id,ruleId:"special",feature:"alignment",value:"right"}
  expect(() => operations(m,[override],"layoutTable")).toThrow()
  const ops = operations(m,[border(target,minimal),text,override,
    {source,target,ruleId:"repeat",feature:"repeatHeader",value:true}])
  const result = await m.revise(ops)
  const first = tables(result)[0]!
  const out = Array.from(first.getElementsByTagName("w:tc"))
  expect(out.map(c => c.getElementsByTagName("w:jc")[0]!.getAttribute("w:val")))
    .toEqual(["center","center","center","left","center","center","left","center","right"])
  for (const [i,c] of out.entries()) {
    const spacing = c.getElementsByTagName("w:spacing")[0]!
    expect(["before","after","line","lineRule"].map(k => spacing.getAttribute("w:"+k))).toEqual(["60","0","360","auto"])
    expect(c.getElementsByTagName("w:sz")[0]!.getAttribute("w:val")).toBe(i < 3 ? "24":"22")
    expect(c.getElementsByTagName("w:rFonts")[0]!.getAttribute("w:ascii")).toBe("Arial")
  }
  expect(out[3]!.getElementsByTagName("w:i")).toHaveLength(1)
  expect(inspect(result).protectedContent).toEqual(inspect(input).protectedContent)
  await expect(m.validate(patch(result,'w:line="360"','w:line="120"'),ops)).rejects.toThrow()
  expect(await m.revise([])).toEqual(input)
})

test("T04 merged and nested grids warn, reject edits and preserve the original", async () => {
  const bytes = fixture("C")
  const m = await openManuscript(bytes)
  expect(m.warnings.map(w => w.reason)).toEqual(["merged-or-nested-grid","nested-table"])
  for (const warning of m.warnings) {
    const op = Operation.parse({documentId:m.documentId,type:"applyProperty",rule:border(warning.target,uniform("none"))})
    await expect(m.revise([op])).rejects.toThrow("protected")
  }
  expect(await m.revise([])).toEqual(bytes)
})

test("T03 multipage table repeats on the existing header and leaves other tables unchanged", async () => {
  const m = await openManuscript(input)
  const target = m.blocks.filter(b => b.kind === "table")[2]!.id
  const ops = operations(m,[border(target,minimal),
    {source,target,ruleId:"repeat",feature:"repeatHeader",value:true}])
  const result = await m.revise(ops)
  const original = tables(input)
  const out = tables(result)
  for (const i of [0,1,3]) expect(out[i]!.toString()).toBe(original[i]!.toString())
  expect(out[2]!.getElementsByTagName("w:tr")).toHaveLength(101)
  expect(out[2]!.getElementsByTagName("w:tblHeader")[0]!.getAttribute("w:val")).toBe("1")
  expect(out[2]!.getElementsByTagName("w:tcBorders")).toHaveLength(303)
  expect(inspect(result).protectedContent).toEqual(inspect(input).protectedContent)
})
