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

For cases requiring clean downloads or revisions, first unlock the synthetic session through the mock provider unless testing Stripe itself. Keep default tests offline. Never enable a test unlock endpoint in production.

| Case | Action and pass condition |
|---|---|
| T01 | Open/save A–C with no edits. Reopen successfully, preserve invariants and inspect in Word without a repair prompt. Compare original and output renders for unexplained changes. |
| T02 | Apply F01–F04 to A. Assert targeted margins, spacing, native heading levels and page breaks. Test both direct formatting and inherited styles. Preserve protected content and inline emphasis. Verify an omitted property, false and zero separately. |
| T03 | Apply F05 to B. Switch full grid to minimal rules. Confirm top, header separator and bottom only in XML and preview. Verify header repeat setting, centered headings and numeric cells, left labels, cell font, spacing and exact values. Test no borders and grid modes too. Title-page layout table stays unchanged. |
| T04 | Apply table changes to C. Preserve widths, merges, nesting, row order and cell text. A precise unsupported warning is acceptable for unsafe complex operations. No such exception for basic tables in T03. |
| T05 | Apply F06–F08 to A and C. Check caption styling, figure anchors, footnotes, bibliography indents, live fields, existing numbering and landscape sections. On a simple unnumbered fixture add continuous numbering, hide first number, verify alignment and no duplicate fields on revision. Check TOC update flag and warning. With A stripped of its TOC, separately test a guide requirement, a direct request and no request. Expect one native levels 1–3 field only when required. Reformat and Undo without duplicates. Preserve manual contents and warn if placement or headings are ambiguous. Verify the generated entries against actual PDF pages. |
| T06 | Upload D guides together. Verify tables, Polish text and provenance. Reject scanned-only, empty, corrupt and unsupported inputs. Warn on partial extraction. Verify AI resolves conflicts before formatting with visible sources and no user decision. Check F09 selected and textual standards against the sources, including 25.4 versus 25 mm margins, quotes, hanging indents, eligible table borders and Polish citation conventions. Keep manual checks out of the operation plan. |
| T07 | Mock structure, requirements and initial conflict resolution. Test unknown roles, malformed output, chunk boundaries, conflicting sources and embedded unrelated instructions. Reject invented IDs and unvalidated operations. Preserve uncertain content with warnings. Check that later requests replace overlapping properties while retaining other rules. Compare standalone `apa7` with an explicit APA 7 request. Test a guide overriding a standard, a correction overriding that guide and partial border and cell overrides. Check initial and follow-up use, guide precedence, negative wording, provenance and visible table borders. Repeat with synthetic live OpenAI before release. |
| T08 | Intentionally remove a paragraph, field, image or cell value in separate runs. Each must block download. Renderer failure cannot publish an unpreviewed candidate. No failed revision replaces a successful one. |
| T09 | Confirm Formatting standard starts empty, can be cleared and accepts either APA 7 or Polish APA 7 without notes or guides. Check downloadable output, retained preset rules through a correction and absence of general APA reference panels. In browser upload A+B combined with conflicting guides. Check the full-page loader, original filename, stable job URL and suffixed Unicode download name. Reopen in a fresh tab after Undo and deny access in a separate profile or after deletion. Reach the first result at count 0 without manual formatting, conflict or role controls. Verify a separate follow-up request counter starting at 0/10, the local deadline, preview watermarks and the font warning. Compare original/result, zoom and navigate. Close the gallery after comparing the original, verify locked controls, complete payment and download the clean formatted PDF and match its hash to the formatted render. Request 12 pt body text and minimal table borders, then change body to 14 pt. Verify borders persist and count reaches 2. Cancel Undo, then confirm it. Check 12 pt, unchanged borders and count 2 after reload. A new caption change yields 3 without restoring 14 pt. Verify download hashes, analysis reuse, no history or redo and Undo disabled at the initial result. |
| T10 | Reject malformed manuscripts and oversized inputs. Two anonymous sessions cannot read each other's artifacts. Verify 14-day expiry for new sessions and no extension of old deadlines. Test delete and expiry during queued, running and completed jobs. Assert data cleanup, no stale publication and no document text in logs. |
| T11 | Start PostgreSQL empty, migrate, recover a crashed worker and retry. Publish once and count a successful follow-up once. Failed requests do not count. Restart and verify current result, undo availability and count persist. Reject stale or duplicate Undo requests. Accept the tenth correction, deduplicate its retry and reject an eleventh even after Undo. |
| T12 | Open representative outputs in desktop Word, compare preview and Word pages, edit a heading and table, update existing and newly generated TOCs, verify their page numbers and refresh a Zotero citation in a disposable copy. Document fonts, versions, differences and remediation. A PDF screenshot alone cannot establish editability. |
| T13 | Use synthetic Responses usage. Check Luna cache reads and writes without double counting, failed work, retry reuse, unknown costs, concurrent budget reservations and denial before dispatch. Look up a job and child revision with an operator key, expand steps in the browser, reject student credentials and remove detail on deletion while preserving anonymous totals. |
| T14 | Verify server-watermarked previews and locked access over HTTP and in the browser. |
| T15 | Verify checkout, payment confirmation, recovery and paid revisions. |
| T16 | Verify refunds, isolation, expiry, deletion and deployment. |

### T14 — Locked documents

- Use A–C. Open both preview responses outside the app with no client scripts. Inspect every page, including landscape pages, plus thumbnails and zoomed tables. Verify visible marks baked into the images, readable text and borders, matching geometry and no embedded clean source. Check network responses for clean bytes. Force watermark failure and try a legacy session with no derivative. Neither may serve a clean preview.
- Verify free report, comparison and deletion. Try both clean routes, a first follow-up, another initial submission with changed instructions, child retry and Undo directly while locked or pending. No file, job, provider call, usage reservation or counter change. Allow only an unchanged failed initial retry. Repeat after cancellation, failure and full refund.

### T15 — One purchase

- Check server prices and method eligibility in Stripe sandbox, including PLN BLIK and Przelewy24, cards, compatible Apple Pay and Google Pay devices and an eligible EUR local method. Verify double-click, cancellation, failure, pending and retry. Tamper with price and currency. No duplicate charge or premature unlock.
- Test invalid signatures, forged returns, wrong order, mode, amount or currency, delayed success, duplicate and reordered events, restart and a closed browser. Reopen the bookmark. Exactly one verified purchase unlocks the correct session at 0/10. Compare clean DOCX and PDF hashes to the private artifacts. Repeat T09 and T11 through the tenth request and Undo without repurchase.

### T16 — Payment lifecycle

- Try another browser, another session and stale revision URLs. Verify no shared caching. Fully refund, replay success and check paid access remains revoked, including during an in-flight edit. Delete or expire during checkout. Late payment must be flagged for resolution without resurrecting content or extending deadlines.
- Verify HTTPS webhook delivery and recovery, separation of test and live credentials, no production mock access, sanitized logs and no document content in checkout metadata. Record method, currency, device and outcome for each sandbox check.

### T09 — preview and revision page outcomes (P13u, P13w, P13x, P13y, P13z)

- Use a synthetic document with one paragraph already matching through inherited styles, a second with three changed properties, one table with only a border change and one protected layout table. Expect exactly two changed items, one paragraph and one table. Verify the three paragraph differences and the visible border change after expanding the initially collapsed categories. Report the protected table separately. The initial follow-up counter stays at 0/10.
- Independently check original and saved values and grouped sources against the DOCX and guide. Check a heading, caption and page setup change each count once. A direct override matching the inherited value contributes zero. Show verified no-change, unverified comparison and warning-only states distinctly. Do not invent totals for older revisions without comparison data.
- Change a paragraph twice and restore its original formatting. Verify the total drops when the difference disappears. Undo restores the previous report without refunding a request. Reload, a failed adjustment and switching preview views must keep the report paired with the current downloadable files.
- Verify independent improvement toggles, keyboard access and space between the checklist and edit form at both widths. Verify status order before source grouping. Each fixed checklist and improvement row has a right-aligned green check with visible Fixed text. Equal observed values read No change needed. A missing original font alone goes under No change needed without increasing the number of fixes. An unreadable output setting links to the expected value in the expanded checklist.
- Verify both filenames end in `_formatMyWork_rev1` before the extension initially. Check increments on successful edits, repeat downloads, failed requests, Undo, reload and a new branch. Inspect the translucent FormatMyWork.com overlay above text and tables while verifying clean download hashes.
- Expand and collapse five-page thumbnails. Check swipe, arrows, zoom, pan, original switch, Escape and focus return. Verify one page scroll, sticky downloads, one expandable rule list with actual outcomes, no internal panels and no APA manual.
- On desktop and a narrow phone, verify the result, category counts and actionable review items are easy to find before download. Check keyboard access to details, comparison, request form, Undo and both downloads. Verify the title-page reminder appears once when applicable. Do not offer unreliable page links after repagination.

### T05 and T12 — editable contents (P19)

For local P19 verification, open the generated DOCX in LibreOffice Writer, rename a heading and move it to another page. Refresh the index, save and reopen the DOCX. Verify one field and compare each visible entry with the actual PDF heading and page. Repeat in desktop Word for T12 during P22.

### T02, T09 and T12 — mandatory title-page separation (P18)

For local P18 verification use LibreOffice Writer to compare the exported DOCX files with the PDF previews and check pagination after editing, saving and reopening copies. Repeat in desktop Word for T12 during P22.

- Use a synthetic Polish thesis with a short, unstyled title block, a blank spacer and an introduction immediately below it. Omit the manual page break and native Title style. Verify that only the title page occupies page 1 and the introduction starts on page 2 in the exported DOCX opened in Word and the PDF preview. Repeat with an abstract, contents or ordinary text first. Verify the following text remains eligible for requested formatting.
- Check the summary displays a specific reminder to format the title page according to institutional requirements. Preserve title text, direct formatting, layout tables, logos, numbering and headers. Verify existing manual breaks, page-break-before and next-page section breaks do not produce a blank page. Repeat after correction and Undo.
- A paper beginning with a single title and body prose must not gain a separate title page or a detection notice. For an ambiguous or unsafe boundary, verify unchanged layout and an actionable manual review warning.

### T02, T03, T07 and T09 consistency regression

Check section inheritance across a chunk boundary and through lower headings. Verify the summary, main chapters with a conflicting native heading level, decimal subsections through depth three, unchanged lists, protected blocks and explicit corrections. Justify ordinary prose across introduction, body, conclusions and appendix. Verify saved paragraph alignment, narrower section requests and group exceptions. Keep quotes and references separate. Repeat on a follow-up without another structure call.

Check APA v5 on inherited blue and manually underlined headings, mixed prose and conclusions. Verify native heading levels, black type, uniform spacing and selective removal of manual first-line prefixes. A Polish post-heading correction changes the first prose paragraph only and survives rebuilding from the original. Preserve quotes, internal tabs, double spaces, title boundaries, inline breaks and manual breaks before unnumbered level 1 headings. Remove only isolated page-break paragraphs between ordinary text and numbered main chapters or level 2 or 3 headings unless an explicit rule requires a new page. Reject a mismatched removal target or an additional deletion. Check that standalone Polish conclusion and reference labels receive Heading 1 despite a prose prediction. Preserve sentences, TOC entries and explicit role corrections. A table interrupts the scope. Check sparse interior page warnings. Verify minimal rules, cleared header shading and consistent type on a simple unmarked table with distinct labels and numeric rows. Ambiguous headers retain their borders. Validate the downloaded DOCX and rendered fonts.

### T06 profile independence

Compile a synthetic non-APA profile using the same version string as an APA profile. Verify its font, color and table typography in DOCX. Preserve original gridlines, shading and unspecified spacing. Reject invalid property values. Switching standards must discard obsolete preset defaults while retaining explicit corrections. With no profile or instructions, verify byte-identical no-op output.

## Release gate

All T01–T16 must pass on the release candidate with linked evidence, including T03 and manual checks. Run offline tests on ordinary changes. Use synthetic inputs for live OpenAI checks. Record unavailable tools or credentials as unverified, never as passes. Block release on unexplained content loss, repair prompts, broken supported tables, unauthorized access or preview/download mismatch. Disclose remaining renderer differences and unsupported layout rules.

### T07 and T09 — Style inference and rule removal

Use a synthetic guide requesting MLA and a note requesting 14 pt headers. Check source attribution, explicit precedence, inferred settings and the review notice. Switch from APA to MLA and back. Verify superseded defaults and stale standard metadata disappear, custom rules survive and protected blocks stay untouched. Restore original prose font sizes, then clear the style. With no remaining rules compare the download hash to the original. Reject invented IDs, invalid target-feature pairs and invalid sizes. Repeat with live synthetic requests before release.

### T02, T05 and T07 — Page setup on title sections

Exercise native and role-assigned titles in shared and separate sections. Check all four preset margins, guide page setup and two consecutive Polish note requests for 35 mm left and 40 mm right. Verify saved DOCX values, other margins, title paragraphs, fields, layout tables, section boundaries and the page setup comparison. Preserve pre-existing landscape exceptions. Allow TOC refresh and hidden first-page numbering while rejecting visible numbering on protected titles. Check reflow in the preview and desktop Word.
