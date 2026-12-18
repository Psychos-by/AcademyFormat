# Acceptance and regression tests

Use [the plan](PLAN.md) for status. This document defines test oracles. Tests below are specifications until executed. Store synthetic fixture sources and expected results under tests/fixtures, repeatable tests under tests and sanitized evidence summaries under docs/evidence. Record tested revision or working tree, OS, renderer and library versions, fonts and commands. Never commit student documents.

## Fixture set

| Fixture | Required contents |
|---|---|
| A — Polish thesis | Separate protected title page, abstract, keywords, headings including manual formatting, body, lists, emphasis, links, Polish characters, superscript, quotes, caption, bibliography, simple footnote and TOC field. |
| B — tables | A full-grid table with caption, confirmed header, labels, decimal commas, negative values, blank cells and inline emphasis. Include a second table with cell-level borders, a multipage table and a title-page layout table. |
| C — preservation | Merged and nested cells, bookmarks, cross-references, embedded image, chart, equation, citation fields, footnotes, landscape section and existing page numbers. Include a synthetic Zotero document for manual checks. |
| D — guides | DOCX rules table, selectable PDF with page-specific instructions, Polish TXT, conflicting notes, scanned-only PDF, partially readable PDF, corrupt file and unsupported RTF. |
| E — failure paths | Invalid archive, encrypted document, over-limit input, ambiguous heading, model response missing IDs, renderer timeout and intentionally damaged candidate. |

Use independent expected values. Check saved XML and relationships in addition to the chosen library's readback. Byte-identical ZIP files are unnecessary. Verify content order, field instructions, bookmarks, table structure, embedded media hashes and relationship targets. Treat generated field results separately from user-authored text.

## Acceptance cases

| Case | Action and pass condition |
|---|---|
| T01 | Open/save A–C with no edits. Reopen successfully, preserve invariants and inspect in Word without a repair prompt. Compare original and output renders for unexplained changes. |
| T02 | Apply F01–F04 to A. Assert targeted margins, spacing, native heading levels and page breaks. Test both direct formatting and inherited styles. Preserve protected content and inline emphasis. Verify an omitted property, false and zero separately. |
| T03 | Apply F05 to B. Switch full grid to minimal rules. Confirm top, header separator and bottom only in XML and preview. Verify header repeat setting, centered headings and numeric cells, left labels, cell font, spacing and exact values. Test no borders and grid modes too. Title-page layout table stays unchanged. |
| T04 | Apply table changes to C. Preserve widths, merges, nesting, row order and cell text. A precise unsupported warning is acceptable for unsafe complex operations. No such exception for basic tables in T03. |
| T05 | Apply F06–F08 to A and C. Check caption styling, figure anchors, footnotes, bibliography indents, live fields, existing numbering and landscape sections. On a simple unnumbered fixture add continuous numbering, hide first number, verify alignment and no duplicate fields on revision. Check TOC update flag and warning. |
| T06 | Upload D guides together. Verify tables, Polish text and provenance. Reject scanned-only, empty, corrupt and unsupported inputs. Warn on partial extraction. Verify AI resolves conflicts before formatting with visible sources and no user decision. Check F09 presets requested in text against recorded examples. |
| T07 | Mock structure, requirements and initial conflict resolution. Test unknown roles, malformed output, chunk boundaries, conflicting sources and embedded unrelated instructions. Reject invented IDs and unvalidated operations. Preserve uncertain content with warnings. Check that later requests replace overlapping properties while retaining other rules. Repeat with synthetic live OpenAI before release. |
| T08 | Intentionally remove a paragraph, field, image or cell value in separate runs. Each must block download. Renderer failure cannot publish an unpreviewed candidate. No failed revision replaces a successful one. |
| T09 | In browser upload A+B combined with conflicting guides. Check the full-page loader, original filename, stable job URL and suffixed Unicode download name. Reopen in a fresh tab after Undo and deny access in a separate profile or after deletion. Reach the first result at count 0 without manual formatting, conflict or role controls. Compare original/result, zoom and navigate. Request 12 pt body text and minimal table borders, then change body to 14 pt. Verify borders persist and count reaches 2. Cancel Undo, then confirm it. Check 12 pt, unchanged borders and count 2 after reload. A new caption change yields 3 without restoring 14 pt. Verify download hashes, analysis reuse, no history or redo and Undo disabled at the initial result. |
| T10 | Reject malformed manuscripts and oversized inputs. Two anonymous sessions cannot read each other's artifacts. Test delete and expiry during queued, running and completed jobs. Assert data cleanup, no stale publication and no document text in logs. |
| T11 | Start PostgreSQL empty, migrate, recover a crashed worker and retry. Publish once and count a successful follow-up once. Failed requests do not count. Restart and verify current result, undo availability and count persist. Reject stale or duplicate Undo requests. |
| T12 | Open representative outputs in desktop Word, compare preview and Word pages, edit a heading and table, update TOC and refresh a Zotero citation in a disposable copy. Document fonts, versions, differences and remediation. A PDF screenshot alone cannot establish editability. |
| T13 | Use synthetic Responses usage. Check discounted cached input, failed work, retry reuse, unknown costs, concurrent budget reservations and denial before dispatch. Look up a job and child revision with an operator key, expand steps in the browser, reject student credentials and remove detail on deletion while preserving anonymous totals. |

## Release gate

All T01–T13 must pass on the release candidate with linked evidence, including T03 and manual checks. Run offline tests on ordinary changes. Use synthetic inputs for live OpenAI checks. Record unavailable tools or credentials as unverified, never as passes. Block release on unexplained content loss, repair prompts, broken supported tables, unauthorized access or preview/download mismatch. Disclose remaining renderer differences and unsupported layout rules.
