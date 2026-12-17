import { z } from "zod"
import { expandRoleRules } from "./resolve.ts"

const Preset = z.enum(["custom", "apa7", "apa7-pl"])
const references = {
  custom: [],
  apa7: [
    "https://apastyle.apa.org/style-grammar-guidelines/paper-format/headings",
    "https://apastyle.apa.org/style-grammar-guidelines/tables-figures/tables",
  ],
  "apa7-pl": ["https://apa7.liberilibri.pl/"],
} as const

// These layout choices agree across both references. Preserve spelling, capitalization,
// language and existing inline emphasis regardless of the manuscript language.
export function presetRules(name: z.infer<typeof Preset>, blocks: unknown, assignments: unknown,
  language?: string) {
  const sourceId = Preset.parse(name)
  const version = "v1"
  const source = { kind: "preset", sourceId, version }
  const templates = sourceId === "custom" ? [] : [
    { target: "heading1", feature: "alignment", value: "center" },
    { target: "heading2", feature: "alignment", value: "left" },
    { target: "heading3", feature: "alignment", value: "left" },
    { target: "heading1", feature: "bold", value: true },
    { target: "heading2", feature: "bold", value: true },
    { target: "heading3", feature: "bold", value: true },
    { target: "heading3", feature: "italic", value: true },
    { target: "dataTable", feature: "tableBorders", value: {
      top: "single", bottom: "single", headerBottom: "single", left: "none", right: "none",
      insideHorizontal: "none", insideVertical: "none",
    } },
  ]
  const scoped = templates.map(t => ({
    ...t, source, ruleId: [sourceId, version, t.target, t.feature].join("-"),
  }))
  return {
    ...expandRoleRules(scoped, blocks, assignments),
    version, sources: [...references[sourceId]], language,
    unsupported: ["citationConversion", "automaticCapitalization", "complexTableLayout"],
  }
}
