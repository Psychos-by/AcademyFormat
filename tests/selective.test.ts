import { expect, test } from "vitest"
import { fixture } from "./fixtures/docx.ts"
import { inspect } from "./comparison.ts"
import { selective } from "./selective.ts"

for (const id of ["A","B","C"] as const) {
  for (const mode of ["noop","font","minimal"] as const) {
    if (mode === "minimal" && id !== "B") continue

    test(`selective ${id} ${mode} preserves everything outside the edit`, () => {
      const input = fixture(id)
      const before = inspect(input)
      const after = inspect(selective(input, mode))
      expect(after.hashes).toEqual(before.hashes)
      expect(after.protectedContent).toEqual(before.protectedContent)
      const doc = after.doc
      // Undo only the independently checked difference, then compare the entire XML.
      if (mode === "font") {
        const run = doc.getElementsByTagName("w:p")[0]!.getElementsByTagName("w:r")[0]!
        const props = run.getElementsByTagName("w:rPr")[0]!
        expect(props.toString().replace(/ xmlns:w="[^"]+"/g, "")).toBe(
          '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr>')
        run.removeChild(props)
      }
      if (mode === "minimal") {
        const table = doc.getElementsByTagName("w:tbl")[0]!
        const rows = Array.from(table.getElementsByTagName("w:tr"))
        expect(rows.map(row => Array.from(row.getElementsByTagName("w:tc"), c => c.textContent))).toEqual([
          ["Grupa","Wynik","Zmiana"], ["Łódź","12,50","-2,10"], ["Gdańsk","","0,00"],
        ])
        expect(rows[0]!.getElementsByTagName("w:tblHeader").length).toBe(1)
        const borders = table.getElementsByTagName("w:tblBorders")[0]!
        for (const side of ["top","bottom","left","right","insideH","insideV"]) {
          const edge = borders.getElementsByTagName("w:" + side)[0]!
          expect(edge.getAttribute("w:val")).toBe(["top","bottom"].includes(side) ? "single" : "nil")
          expect(edge.getAttribute("w:sz")).toBe("8")
          edge.setAttribute("w:val", "single")
        }
        expect(table.getElementsByTagName("w:tcBorders").length).toBe(3)
        for (const cell of Array.from(rows[0]!.getElementsByTagName("w:tc"))) {
          const edges = cell.getElementsByTagName("w:tcBorders")[0]!
          expect(edges.childNodes.length).toBe(1)
          const line = edges.getElementsByTagName("w:bottom")[0]!
          expect(line.getAttribute("w:val")).toBe("single")
          expect(line.getAttribute("w:sz")).toBe("8")
          edges.parentNode!.removeChild(edges)
        }
      }
      expect(after.xml()).toBe(before.xml())
      expect(inspect(input).xml()).toBe(before.xml())
    })
  }
}
