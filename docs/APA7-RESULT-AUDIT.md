# APA 7 result audit for the generated Polish coursework sample

18 December 2026 · Desktop application workflow · APA 7 v2 · Local scripted demo

**Release recommendation — treat this result as incomplete.** The app published a three-page file as ready even though it changed just **one of 43 top-level paragraphs**. The first page mixes title information and main text, all 16 body paragraphs identified in this review retain their original formatting, and the two source entries are untouched. Fix recognition and reporting before adding more formatting defaults.

## Evidence and limits

I matched the generated original to the stored input by SHA-256, checked the selected standard and the revision report, compared the original and delivered DOCX package parts, and reviewed all three pages of both stored PDF renders. The successful job selected APA 7 with no written instructions. A separate failed job on the same input was excluded. Replaying the scripted demo reproduced every decompressed DOCX part in the delivered file. This is direct evidence about the demo. The live model and desktop Word were not tested.

| Measurement | Observed result |
|---|---|
| Saved output | Only the main document XML changed. Paragraph 9 changed and the section switched from A4 to US Letter. The four 25.4 mm margins were already correct. |
| Content preservation | All top-level paragraph text matched. The entire table XML was unchanged. This preserved the data and also preserved the unwanted grid. |
| Role recognition | 84 of 87 blocks were unknown. The other three were one Heading 1, one table and one section. The 84 include table cells and their paragraphs. They are not 84 independent student paragraphs. |
| Actual formatting | 11 properties targeted paragraph 9 and five targeted the section. These 16 instructions include settings that already matched. Only 1 of 39 nonempty top-level paragraphs changed. |
| Body coverage | Of 16 ordinary prose paragraphs identified by inspection, 0 were classified as body. Eight retained 1.15 spacing, five retained 1.5 and three retained 1.2. None had double spacing. |
| Preview | Three pages before and after. The renderer reported three missing fonts. PDF runs used Liberation Sans, Carlito and Liberation Serif. These substitutions compound differences already present in the DOCX. |

Paragraph numbers below count top-level Word paragraphs from one, including blanks and break paragraphs, and exclude table cells. Page numbers refer to the delivered preview. They are independent of internal block IDs.

## What the student sees

### Page 1 — title and introduction share a page

Paragraphs 1–8 form a plausible title block. The strongest clues are the centered institution and course lines, a large central title, right-aligned identification lines and the change to section text at paragraph 9. There is no native Title style or page boundary there. The first explicit page break comes after paragraph 17. The opening heading, several paragraphs, another heading and three list items all remain on the cover.

The three adjacent paragraphs immediately below the opening heading show the failure particularly clearly. These are effective Word settings, including inherited defaults.

| Paragraph | Font | Color in PDF | Line spacing | After | Alignment | First line |
|---|---|---|---|---|---|---|
| 10 | Times New Roman 12 pt | Black | 1.5 | 0 pt | Justified | 12.5 mm |
| 11 | Calibri 11.5 pt | #343541 | 1.2 | 10 pt | Left | 0 |
| 12 | Arial 11 pt | Black | 1.15 | 6 pt | Justified | 0 |

Our selected profile would normally use Times New Roman 12 pt, double spacing, no extra paragraph spacing, left alignment and a 12.7 mm first-line indent. The same three-way inconsistency recurs on pages 2 and 3. Changing the renderer alone cannot fix this.

### Across pages — seven heading candidates use incompatible styles

| Paragraphs | Actual result | Recommended treatment |
|---|---|---|
| 9 | The only reformatted heading. Centered and bold at 12 pt, still blue (#365F91). | Treat the start of the main text as a page boundary. Preserve the existing wording. |
| 13, 19, 24 | A manually underlined 14 pt heading, a blue 13 pt Heading 2 and a bold 13 pt Normal paragraph. | Reconcile numbering, local hierarchy and adjacent prose. Check whether 19 is a peer of 13 despite its Word style. |
| 30, 34 | A manually bold 14 pt numbered subheading and a blue 13 pt Heading 2 (#4F81BD). | Detect the probable subsection relationship. Flag the uncertain parent instead of inventing or changing numbers. |
| 38 | Centered bold 14 pt Normal paragraph above concluding prose. | Separate the conclusion label from its body and apply the appropriate heading level. |

**A Level 1 heading does not automatically require a new page under APA 7.** The title page, abstract if present, main text, references and appendices are separate major parts. Headings within the main text can continue on the current page. For this file the missing boundary is after paragraph 8. Paragraphs 18 and 29 already contain manual breaks. Check those before adding more. An institutional rule asking for every chapter on a new page should override the default. See the [APA student paper checklist, page 2](https://apastyle.apa.org/instructional-aids/publication-manual-formatting-checklist.pdf#page=2).

### Page 2 — table, caption and source note

The 7 × 3 table retains its full grid, shaded top row, mixed alignment and two font families (15 Arial cells and six Times New Roman cells). The first row is bold and shaded but has no explicit Word header flag. The report skipped both table text and borders because the header was unconfirmed. Paragraphs 25 and 26, the caption and source note, were also missed. The note remains 9 pt.

Use position, labels, cell types, row formatting and the nearby caption together. For confirmed simple data tables, verify top, header separator and bottom borders in the actual preview. If uncertain, explain the skip and separate safe table-wide settings from header-dependent changes. Keep merged, nested and layout tables protected. Preserve the source wording, emphasis, values and decimal commas.

### Page 3 — sources left in the body

Paragraph 41 is the Polish source-materials label **“Materiały źródłowe”**. It is bold Normal text. The following two entries use different numbering conventions and fonts (Times New Roman 11 pt and Arial 10 pt), with no hanging indents. They follow the conclusion on the same page. This is a strong candidate for a source list. Whether both entries belong in a formal APA reference list requires review.

Detect the label separately from the entries. Consider Polish variants such as *Bibliografia*, *Literatura*, *Źródła* and *Wykaz literatury*, plus English equivalents. Check end position, repeated entry patterns and citation cues. For a confirmed references section, start the centered bold label on a fresh page and apply double spacing with a 12.7 mm hanging indent to entries only. Preserve entry order, numbering, URLs and citation fields. Flag inconsistent notation without rewriting it.

Paragraph 36 is a 25-word quotation candidate. It has a 17 mm left indent, single spacing and italics. Do not infer a long quotation solely from indentation. Preserve intentional emphasis and flag uncertain quotation boundaries. Neither the DOCX nor the PDF contained page numbers. The current footer-only operation cannot supply APA's upper-right header.

## Why this happened

| Local replay using the same original | Properties planned | Distinct targeted blocks | Result |
|---|---:|---:|---|
| Scripted demo | 16 | 2 | Matches the delivered DOCX part for part. |
| Regular offline provider | 38 | 4 | Recognizes both native Heading 2 paragraphs as well. Still finds no body paragraphs. |
| Diagnostic with supplied roles and confirmed header | 276 | 31 | Candidate passed DOCX integrity validation. This is a controlled comparison, not automatic detection or visual acceptance. |

1. [The demo](../tests/fixtures/provider.ts) recognizes body text through an exact phrase from a different fixture. Its heading rule handles only Heading 1. The [regular offline provider](../packages/intelligence/src/fake.ts) expects explicit style IDs. All 40 Normal paragraphs here inherit Normal implicitly. Three headings have explicit styles. A blanket fallback to body would also misclassify the cover, sources and manual headings.
2. [The inspector](../packages/docx/src/inspect.ts) provides text and explicit style IDs but little of the visual evidence required for these distinctions. The representation needs resolved styles, typography, spacing, alignment, breaks, numbering and nearby block context. The current role vocabulary also lacks a dedicated reference heading, table source note and title subroles.
3. [The preset](../packages/instructions/src/presets.ts) applies properties by recognized role. It omits color, native heading assignment and major-part boundaries. Even a correctly recognized heading can inherit blue. The [protection rules](../packages/instructions/src/resolve.ts) intentionally skip title content and shared title sections. Detecting a title alone will not separate or safely format it.
4. [The worker](../packages/server/src/worker.ts) validates integrity and renders the file but has no minimum formatting coverage check. Corrections normally reuse the previous assignments. Repeating the same formatting request cannot reliably repair missed roles.

## Recommended order before release

1. **Make incomplete results obvious.** Distinguish scripted demo, local rules and live analysis. For this run show “Only 1 of 39 nonempty paragraphs changed. No body text was recognized. Check the title page, table and references.” Separate changed, already matching, skipped and unverified content. Base counts on effective before/after differences. Do not penalize a correctly formatted paper for needing zero edits.
2. **Detect document regions before applying rules.** Resolve Word defaults, style inheritance, theme colors and direct run formatting. Combine visual cues, Polish and English labels, numbering and sequence. Keep uncertain classifications visible. Permit a fresh structure pass from the immutable original when a correction points out a missed region.
3. **Isolate the cover and references.** For this sample keep paragraphs 1–8 together and start paragraph 9 on page 2. Prefer a paragraph page-break setting when safe. Do not add a second break or an empty cover here. When no title block exists, offer an explicit blank-cover option or follow a supplied requirement. Never invent identity details. Where permitted, normalize title typography and spacing while preserving institutional layout, logos and fields. Flag a cover that still overflows after rendering.
4. **Normalize typography and verify the result.** Apply one consistent body style and native heading levels. Default ordinary text and headings to black as an application choice, preserving intentional exceptions, hyperlinks, highlighting and meaningful color. Verify rendered fonts and substitutions. Keep explicit guide and correction overrides. Compare actual DOCX properties and rendered output independently.
5. **Add this pattern as a regression case before TOC generation.** Use a synthetic generator with expected roles independent of the classifier. Require all 16 prose paragraphs to be recognized, both reference entries to be formatted, the cover to end before the main text, headings to have consistent levels or an explicit uncertainty warning, and a visible table-border change on the confirmed-header path. Check no duplicate breaks after correction and Undo, unchanged content and fields, and page numbers in Word and PDF. Include counterexamples with no cover, an existing separate cover, a body mention of references and an already-correct paper.

The [APA setup guide](https://apastyle.apa.org/instructional-aids/student-paper-setup-guide.pdf) and [font guidance](https://apastyle.apa.org/style-grammar-guidelines/paper-format/font) allow several fonts. The selected family and proposed black default are product choices. This review concerns the selected English APA 7 profile on Polish text. It does not evaluate the Polish profile or certify a complete APA submission.
