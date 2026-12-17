import { mkdirSync, writeFileSync } from "node:fs"
import { fixture } from "./fixtures/docx.ts"
import { differences, inspect } from "./comparison.ts"
import { officeKit } from "./office-kit.ts"
import { selective } from "./selective.ts"

const dir = "artifacts/probe"
mkdirSync(dir, {recursive:true})
for (const id of ["A","B","C"] as const) {
  const input = fixture(id)
  writeFileSync(`${dir}/${id}.docx`, input)
  for (const mode of ["noop","font","minimal"] as const) {
    if (mode === "minimal" && id !== "B") continue
    for (const edit of [officeKit, selective]) {
      const result = await edit(input, mode)
      writeFileSync(`${dir}/${id}-${edit.name}-${mode}.docx`,result)
      console.log(id, edit.name, mode, "inventory differences", differences(input,result),
        "identical main XML", inspect(input).xml() === inspect(result).xml())
    }
  }
}
