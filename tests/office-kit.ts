import {
  openDocx,
  paragraphs,
  setRunFont,
  setTableRangeBorders,
  tableColumnCount,
  tables,
  toUint8Array,
} from "@office-kit/docx"

// P02 probe only. Targets are fixed by the synthetic fixture contract.
export async function officeKit(
  input: Uint8Array,
  mode: "noop" | "font" | "minimal",
): Promise<Uint8Array> {
  const doc = openDocx(input)
  if (mode === "font") {
    const run = paragraphs(doc)[0]?.children[0]
    if (run?.kind !== "run") throw new Error("Missing first fixture run")
    setRunFont(run, "latin", { name: "Arial" })
  }
  if (mode === "minimal") {
    const table = tables(doc)[0]
    if (!table || table.rows.length < 2) throw new Error("Missing fixture grid")
    const grid = {
      firstRow: 0,
      lastRow: table.rows.length - 1,
      firstColumn: 0,
      lastColumn: tableColumnCount(table) - 1,
    }
    const line = { style: "single", size: 8, color: "000000" }
    setTableRangeBorders(table, grid, "none", undefined)
    setTableRangeBorders(table, grid, "top", line)
    setTableRangeBorders(table, grid, "bottom", line)
    // Office Kit mirrors the header separator on the next row's facing edge.
    setTableRangeBorders(table, { ...grid, lastRow: 0 }, "bottom", line)
  }
  return toUint8Array(doc)
}
