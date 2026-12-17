# AcademyFormat MVP specification

## Product boundary

A student supplies one existing DOCX and formatting requirements. The service returns a preview and an editable DOCX. The student's words and research remain their own. An unsupported rule must be visible to the student. Never claim blanket APA or university compliance.

| Input or output | MVP behavior |
|---|---|
| Manuscript | Exactly one readable, unencrypted DOCX. Reject other formats, invalid packages and macro-enabled files. |
| Instructions | Zero or more DOCX, text-based PDF or TXT files, optionally combined with notes and a preset. No RTF or OCR. Preserve filename and source location for extracted rules. |
| Notes | Free text, including Polish and English. Treat instructions as formatting preferences only. |
| Presets | Custom, APA 7 and Polish APA 7 layout subsets. Document supported rules and sources. |
| Preview | Page-by-page browser preview of the selected revision, zoom, navigation and original/formatted switch. PDF is an internal rendering format. |
| Download | Only the validated DOCX corresponding to the selected preview. Student can delete the session. |

## Student journey

1. Upload a manuscript and provide at least one source of requirements. If all are absent, prompt for a guide, note or preset. Explain AI use, temporary storage and deletion before upload.
2. Inspect files. Explain invalid or empty inputs per file. Reject scanned-only PDFs. Identify pages with apparent content but no usable text and warn about partial extraction. Never silently discard a guide.
3. Analyze requirements and document structure independently. Show progress and recoverable errors. Classify logical blocks without physically splitting the document.
4. Present effective settings, conflicting instructions, uncertain sections and unsupported requirements. Show sources, including PDF page or DOCX/TXT block where available. Let the student resolve conflicts, correct roles and protect sections. No conflict means formatting can proceed directly.
5. Apply supported changes to a copy, verify integrity, render and display the result. Show what changed and what could not be verified. Block release on unexplained content differences, unreadable output or failed rendering.
6. Accept follow-up instructions or manual setting changes, regenerate from the original and retain previous successful revisions. A failed adjustment must leave the previous result accessible.
7. Download the selected revision or delete the session. Explain that local fonts and Word pagination can differ from the preview.

## Requirements policy

Explicit student overrides take priority over guide rules, followed by selected preset defaults. Show overridden rules. Ask for a choice when guides disagree or an override is ambiguous. Missing properties keep their original values. Never infer a mandatory requirement from an example without labeling the assumption. Protect the title page by default. If a global change would affect a protected area, isolate the change or report it as unsupported.

## Required formatting capabilities

| ID | Area | Behavior |
|---|---|---|
| F01 | Page | Paper size, margins, orientation, gutter, header/footer distances. Preserve existing landscape exceptions unless explicitly targeted. |
| F02 | Characters | Font family, size, color, bold, italic and underline by role. Preserve inline emphasis, links, superscripts and subscripts unless specifically targeted. Handle direct formatting overriding styles. |
| F03 | Paragraphs | Alignment, first-line/hanging and side indents, line spacing, space before/after, widow/orphan, keep together, keep with next and page break before. |
| F04 | Structure | Detect title page, abstract, keywords, contents, introduction, headings 1–3, body, quotes, lists, captions, bibliography, conclusions and appendices. Use native heading styles, optional new chapter pages and preserve existing numbering. Leave unknown blocks untouched pending review. |
| F05 | Tables | Mandatory basic table formatting as detailed below. |
| F06 | Figures and captions | Preserve images, charts, anchors and equations. Format existing figure/table captions independently, including number and title when distinguishable. Preserve automatic fields. |
| F07 | Notes and references | Apply footnote typography, spacing and indentation. Format bibliography paragraphs including hanging indents. Preserve citation software fields, hyperlinks, source text and entry order. |
| F08 | Pagination and contents | Preserve existing fields and numbering. Support continuous page numbering, alignment, typography and hiding first-page number in simple sections. Keep existing TOC fields and request refresh on open where supported. Warn if cached page numbers may be stale. |
| F09 | Presets | Apply only verified layout rules. Support Polish characters and document language metadata. List unsupported rules, especially citation conversion. |

### F05 — required table behavior

- Recognize actual Word tables and keep their cell contents out of the surrounding body paragraph pass. Distinguish data tables from layout tables on title pages. Protect uncertain tables until confirmed.
- Support table-level and cell-level font family, size, paragraph spacing, line spacing and text alignment. Allow distinct header, first-column and remaining-cell rules. Use header precedence at intersections. Preserve inline emphasis and numeric strings, including Polish decimal commas.
- Support uniform grid, no borders and minimal horizontal rules. Control top, bottom, header separator, inside horizontal and vertical borders. Account for existing cell borders and table styles which may otherwise reintroduce lines.
- Format confirmed header rows and optionally repeat them across pages. Do not invent a header. Preserve row and column counts, merged spans, widths, row order, embedded objects and nesting. Skip unsafe operations on complex tables with a specific warning.
- For a simple Polish APA 7 example, apply top, header-separator and bottom rules without vertical gridlines. Center headers, generally left-align first-column labels and center numeric cells. Preserve long-text exceptions. Format an existing distinguishable number in bold and title in italics. Do not generate missing captions, notes or values.
- Basic tables must work in the editable DOCX and the preview. Passing by skipping all tables is prohibited. See [T03 and T04](ACCEPTANCE.md).

Preset references for implementation include the [Polish APA 7 adaptation](https://apa7.liberilibri.pl/) and [APA table guidance](https://apastyle.apa.org/style-grammar-guidelines/tables-figures/tables). Record source, version and supported subset with each preset.

## Deferred

Later releases may include section-specific numbering from the introduction, Roman front matter, automatic TOC generation and refresh, numbering conversion, mirrored layouts, table resizing, repeating complex multirow headers, caption creation, citation conversion, text cleanup, university templates and other file formats. Accounts, billing, subscriptions, OCR, full document editing and manual review services are outside the MVP.
