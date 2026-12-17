import { test, expect } from "vitest"
import { fixture } from "./fixtures/docx.ts"
import { differences, inspect } from "./comparison.ts"
import { officeKit } from "./office-kit.ts"

for (const id of ["A","B","C"] as const) {
  for (const mode of ["noop","font","minimal"] as const) {
    if (mode === "minimal" && id !== "B") continue
    test(`Office Kit ${id} ${mode} round trip`, async () => {
      const input = fixture(id)
      const output = await officeKit(input, mode)
      expect(differences(input, output)).toEqual([])
      const { doc } = inspect(output)
      if (mode === "font") {
        const font = doc.getElementsByTagName("w:p")[0]!.getElementsByTagName("w:rFonts")[0]!
        expect(font.getAttribute("w:ascii")).toBe("Arial")
        expect(font.getAttribute("w:hAnsi")).toBe("Arial")
      }
      if (mode === "minimal") {
        const table = doc.getElementsByTagName("w:tbl")[0]!
        const grid = table.getElementsByTagName("w:tblBorders")[0]!
        const styles = ["top","left","bottom","right","insideH","insideV"].map(side =>
          grid.getElementsByTagName("w:" + side)[0]!.getAttribute("w:val"))
        expect(styles).toEqual(["single","nil","single","nil","nil","nil"])
        const rows = Array.from(table.getElementsByTagName("w:tr"))
        expect(rows[0]!.getElementsByTagName("w:tblHeader").length).toBe(1)
        expect(rows.map(row => Array.from(row.getElementsByTagName("w:tcBorders"), borders =>
          Array.from(borders.getElementsByTagName("*"), edge => [edge.tagName,edge.getAttribute("w:val")]))))
          .toEqual([Array(3).fill([["w:bottom","single"]]), Array(3).fill([["w:top","single"]]), []])
      }
    })
  }
}
