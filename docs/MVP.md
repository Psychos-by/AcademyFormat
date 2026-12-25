# Format My Work MVP specification

## Product boundary

A student supplies one existing DOCX and formatting requirements. The service returns a preview, editable DOCX and PDF. The student's words and research remain their own. An unsupported rule must be visible to the student. Never claim blanket APA or university compliance.

| Input or output | MVP behavior |
|---|---|
| Manuscript | Exactly one readable, unencrypted DOCX. Reject other formats, invalid packages and macro-enabled files. |
| Instructions | Zero or more DOCX, text-based PDF or TXT files, optionally combined with notes and a preset. No RTF or OCR. Preserve filename and source location for extracted rules. |
| Notes | Free text, including Polish and English. Treat instructions as formatting preferences only. |
| Presets | Use a catalog of optional rule configurations. Initially offer APA 7 and Polish APA 7 with no selection by default. Without a selected or requested profile apply only supplied rules. A selection alone suffices with a DOCX. Accept explicit standards in text or guides as well. Treat a standalone `apa7` note as an explicit APA 7 request, initially or on follow-up. Document supported rules and sources. |
| Preview | Page-by-page browser preview of the selected revision, zoom, navigation and original/formatted switch. The server embeds a visible translucent FormatMyWork.com watermark into every page of both previews, including thumbnails. |
| Download | After payment offer the current validated formatted DOCX and matching PDF without watermarks. Deletion remains free. |

## Student journey

1. Upload a manuscript and provide guides or describe requirements in plain language. Explain AI use, temporary storage and deletion before upload.
2. Inspect files. Explain invalid or empty inputs per file. Reject scanned-only PDFs. Identify pages with apparent content but no usable text and warn about partial extraction. Never silently discard a guide.
3. Analyze requirements and document structure independently. Cover the page with a progress indicator during processing and restore controls on failure. Show the original filename during processing and above the preview. Once queued, offer a stable bookmark in the address bar that opens the current result in the same browser profile until deletion or expiry. Classify logical blocks without physically splitting the document.
4. AI resolves initial requirements together before formatting. Show verified outcomes, grouped rule sources and actionable limitations. No manual formatting controls, role corrections, conflict prompts or warning approvals.
5. Apply supported changes to a copy, verify integrity, render and display the result. Show what changed and what could not be verified. Block release on unexplained content differences, unreadable output or failed rendering.
6. Unlock one manuscript session through Stripe Checkout. After payment accept changes in natural language only. Regenerate from the immutable original using the updated requirements. Keep the current result available if an adjustment fails.
7. Offer Undo instead of history. Confirm with “Undo the latest change? All changes from your last request will be lost. Your change count will stay the same.” Cancel keeps the current result. Undo restores the previous successful result and its requirements. There is no redo. Disable Undo at the initial result.
8. After unlocking, download the current validated result with `_formatMyWork_rev1` before either extension for the first version and increasing numbers for successful adjustments or delete the session. Explain that PDF fonts and page breaks can differ from Word. Display the local expiry date and time beside the correction count. New sessions and their bookmarks expire 14 days after session creation.

## One-time payment per manuscript

- Show the price, currency, included edits and expiry before upload and again before checkout. The initial formatting, report, both watermarked previews and deletion are free. Only offer checkout for a validated result.
- Locked documents allow **zero follow-up requests**. Disable editing, Undo and clean downloads and explain how to unlock them. Enforce the same restrictions on the server. A retry of a failed initial job may only reuse its original inputs.
- Offer Stripe-hosted Checkout with cards, Apple Pay and Google Pay where eligible. Offer BLIK in PLN, Przelewy24 and eligible regional methods such as iDEAL/Wero, Bancontact and MB WAY in EUR. Configure prices per currency before sale.
- Pending, cancelled and failed payments remain locked. Show status and allow safe recovery without a second purchase. Verified payment unlocks both clean downloads and all ten follow-ups across revisions and Undo. Keep the existing same-browser access and original 14-day deadline. Returning from checkout must not grant access by itself.
- A full refund revokes paid access. Deletion and expiry remain final even if confirmation arrives late. Explain access limits, support and refund terms before payment.

## Preview and revision page

Show students what formatting changed and what still needs their attention when the result opens. Keep the original/formatted preview, request form, Undo and downloads easy to reach on desktop and mobile.

- Lead with the number of distinct items with verified formatting changes. Break down the total by category, including paragraphs, headings, tables, captions and page setup. Count one paragraph once even when several properties changed. Count cell and border edits under their parent table. Label the ten-request allowance separately as follow-up requests used.
- Compare effective formatting in the immutable original and the current validated result, including inherited styles and direct overrides. Exclude unchanged, protected, skipped and unverifiable items from the total. Distinguish a verified no-change result from incomplete comparison coverage. Avoid unsupported claims about word counts or compliance.
- Use one scrolling column. Only downloads sit to the right on desktop. Keep them accessible below the summary on mobile. Show up to four page thumbnails (three on narrow phones), expandable in place. Open a full-screen gallery with page controls, swipe, zoom, pan, version switch and keyboard dismissal. Link to a specific page only where reliable.
- Show all verified improvements grouped by category, property and before/after values. Keep each category collapsed initially with its count visible. Group the expandable checklist by Needs review, Fixed, No change needed and Not relevant, then by source. Mark every corrected row in both sections with a green check and the word Fixed on the right. Link directly to settings to check in Word when the saved result is uncertain. Include missing original values alone under No change needed. Exclude inapplicable settings from the check count. Place the edit form after review and checks.
- Show distinct actionable review items separately from general guidance. Explain what was skipped and why. Include the title-page reminder when applicable. Update the report with each successful revision or Undo. A failed request leaves the previous report and files together.

## Requirements policy

AI reconciles initial guides, notes and requested presets together. Prefer explicit instructions over examples and preset defaults. Retain conflict decisions and sources in the revision record. When a safe choice is unavailable, preserve the affected content and report the limitation. Protect the title page by default.

For a named style outside the catalog, let AI estimate supported layout settings from the requested style and label them for review. Interpret informal terms by likely intent, including “14pt headers” as section headings absent page or table context. Switching styles replaces prior style defaults while retaining explicit custom settings. Allow withdrawal of a scoped formatting feature to restore original formatting, or removal of all style defaults. Never delete manuscript content.

Each later request overrides earlier requirements only where the same targets and properties overlap. Preserve unrelated requirements. Count each successful follow-up request once, even if it changes several properties. Display “Follow-up requests used: 0/10” initially. Limit each session to ten successful follow-ups. Keep Undo and downloads available at the limit. Failed requests, retries of the same completed request and Undo never change the count.

## Required formatting capabilities

| ID | Area | Behavior |
|---|---|---|
| F01 | Page | Paper size, margins, orientation, gutter, header/footer distances. Apply these settings to sections containing titles too, whether requested by preset, inferred style, guide or note. Preserve existing landscape exceptions unless explicitly targeted. |
| F02 | Characters | Font family, size, color, bold, italic and underline by role. Preserve inline emphasis, links, superscripts and subscripts unless specifically targeted. Handle direct formatting overriding styles. |
| F03 | Paragraphs | Alignment, first-line/hanging and side indents, line spacing, space before/after, widow/orphan, keep together, keep with next and page break before. |
| F04 | Structure | Detect title page, abstract, keywords, contents, introduction, headings 1–3, body, quotes, lists, captions, bibliography, conclusions and appendices. Use native heading styles, optional new chapter pages and preserve existing numbering. Leave unknown blocks untouched and retain their classification internally. |
| F05 | Tables | Mandatory basic table formatting as detailed below. |
| F06 | Figures and captions | Preserve images, charts, anchors and equations. Format existing figure/table captions independently, including number and title when distinguishable. Preserve automatic fields. |
| F07 | Notes and references | Apply footnote typography, spacing and indentation. Format bibliography paragraphs including hanging indents. Preserve citation software fields, hyperlinks, source text and entry order. |
| F08 | Pagination and contents | Preserve existing fields and numbering. Support continuous page numbering, alignment, typography and hiding first-page number in simple sections. Keep existing TOC fields. When requested by the student or required by a guide and missing, insert one editable Word TOC from heading levels 1–3. Avoid duplicating manual contents. Verify rendered page numbers and request refresh on open where supported. Warn if cached page numbers may be stale. |
| F09 | Presets | Apply only verified layout rules. Keep manual guidance for unsupported and conditional rules distinct from applied settings. Retain the standard and source links across corrections and Undo. Support Polish characters and document language metadata. Flag unsupported user requests, including citation conversion. Omit general APA explanations and reference checklists from results. |

### F04 — mandatory title-page separation

Detect a leading title page even when it consists of only a few unstyled lines with no explicit break. Consider the institution, author, thesis title, supervisor, place and year together with the start of the next section. A single heading alone is insufficient evidence. Preserve title-page content, paragraph and character formatting, images and layout tables. Page setup may reflow the title. Do not introduce visible first-page numbering. Leave title-page design to the student.

Start the first following content on a fresh page in both the editable DOCX and the preview, whether it is an abstract, contents, introduction or other opening text. Respect existing page and section boundaries. Avoid duplicate breaks and blank pages across revisions. Show a visible reminder in the formatting summary whenever a title page is detected, including when it was already separated. Suggested wording is “Title page detected. Please check and format it in Word according to your institution’s requirements.”

If the boundary is uncertain or cannot be safely applied, preserve the original layout and tell the user to check the separation manually. When there is no title page, leave the opening content on its original page and omit the title-page reminder.

### F03–F04 — consistent prose and headings

Track semantic section and block role separately. Inherit context through subordinate headings across model chunks. Reconcile written chapter numbers with heading evidence while preserving lists and explicit corrections. Keep classification details in the revision record. General prose instructions include the introduction, main chapters, conclusions and appendices. Section-specific instructions within the same request take precedence for the named property. Keep quotes, references, lists, titles, headings, tables, captions and footnotes outside that group.

Apply APA prose defaults to ordinary paragraphs, introductions, conclusions and appendix prose. Use native heading levels and consistent heading color and decoration. A post-heading indent request applies only to the next eligible prose paragraph, skipping empty spacers. When setting first-line indentation, simple prose may replace one leading tab or 3–8 leading ASCII spaces before a letter with paragraph formatting. Preserve internal whitespace, numbered lists, quotations, fields and complex runs. Recognize standalone section labels such as Podsumowanie as headings, separate from the prose that follows. APA defaults let numbered main chapters and level 2 and 3 headings flow with the text. Remove an isolated manual page break immediately before such a heading after ordinary prose, lists or quotes in the same section. Preserve other manual breaks, protected boundaries and explicit page-start requirements. Flag sparse interior preview pages for review.

### F05 — required table behavior

- Recognize actual Word tables and keep their cell contents out of the surrounding body paragraph pass. Distinguish data tables from layout tables on title pages. Protect uncertain tables and explain skipped changes.
- Support table-level and cell-level font family, size, paragraph spacing, line spacing and text alignment. Allow distinct header, first-column and remaining-cell rules. Use header precedence at intersections. Preserve inline emphasis and numeric strings, including Polish decimal commas.
- Support uniform grid, no borders and minimal horizontal rules. Control top, bottom, header separator, inside horizontal and vertical borders. Account for existing cell borders and table styles which may otherwise reintroduce lines.
- Format confirmed header rows and optionally repeat them across pages. For simple data tables, allow distinct styled labels above a consistently numeric column as evidence of a header. Clear direct first-row shading under APA defaults. If uncertain, apply only common typography and flag header-dependent rules. Preserve row and column counts, merged spans, widths, row order, embedded objects and nesting. Skip unsafe operations on complex tables with a specific warning.
- For a simple Polish APA 7 example, apply top, header-separator and bottom rules without vertical gridlines. Center headers, generally left-align first-column labels and center numeric cells. Preserve long-text exceptions. Format an existing distinguishable number in bold and title in italics. Do not generate missing captions, notes or values.
- Basic tables must work in the editable DOCX and the preview. Passing by skipping all tables is prohibited. See [T03 and T04](ACCEPTANCE.md).

Student-paper sources include the [APA setup guide](https://apastyle.apa.org/instructional-aids/student-paper-setup-guide.pdf), [APA checklist](https://apastyle.apa.org/instructional-aids/publication-manual-formatting-checklist.pdf), [reference examples](https://apastyle.apa.org/style-grammar-guidelines/references/examples), the [Polish APA 7 adaptation](https://apa7.liberilibri.pl/) and [APA table guidance](https://apastyle.apa.org/style-grammar-guidelines/tables-figures/tables). Record source, version and supported subset with each preset.

## Internal usage

Operators can inspect estimated AI spend by UTC day, document, revision, attempt and step using a private dashboard and a job UUID. Track cached tokens, retries, failures and local reuse independently of the student change count. Allow configurable revision, document and daily budgets. Keep only anonymous totals after cleanup. See [D16](ARCHITECTURE.md#d16--ai-usage-and-limits-2026-12-18).

## Deferred

Later releases may include section-specific numbering from the introduction, Roman front matter, numbering conversion, mirrored layouts, table resizing, repeating complex multirow headers, caption creation, citation conversion, text cleanup, university templates and other file formats. Accounts, recurring billing, subscriptions, OCR, full document editing and manual review services are outside the MVP.
