import { expect, test } from "vitest"
import type { ManuscriptFormat } from "@academy/core"
import { manuscriptFormat } from "@academy/docx"

test("the DOCX adapter identifies a supported manuscript format", () => {
  const format: ManuscriptFormat = manuscriptFormat
  expect(format).toBe("docx")
})
