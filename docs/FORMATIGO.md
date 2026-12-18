# What students see after formatting

18 December 2026 · Format My Work release research

**Release update after the comparison.** P13h adds “Corrections applied: 0/10”, a 14-day deadline for new sessions, watermarked previews and clean PDF downloads with a font and pagination warning. The comparison below describes the earlier build.

**Lead with what the student should check before submitting.** Keep the editable download and revision controls easy to reach. Our biggest gap is that a student can see a list of settings and “Changes: 0” immediately after substantial formatting. A clearer label and a short review summary would help even before we can measure every formatting difference.

## What Formatigo showed in Safari

I inspected one completed Polish job on desktop before payment, expanded the page gallery, checks and delivery details, and opened and closed an enlarged preview. The counts and offer below belong to that session. I did not verify the analysis independently, purchase files, test deletion or inspect the paid report. No private link or manuscript is needed to reproduce the design ideas.

1. **Outcome first.** A large heading on a warm neutral background leads into three prominent numbers in the left column. The page reported **24 corrections, 0 words changed, 1 item to check**. A sentence repeats the preservation claim. The checkout card on the right is visible at the same time.
2. **Visual evidence.** Two white, zoomable page images compare an overlapping passage. The formatted page has a repeated diagonal preview watermark. The passage starts at different heights and the surrounding content differs. A caption explains repagination, names the faculty template and reports nine processed pages. A collapsed gallery offers all nine previews.
3. **What changed.** The 24 corrections break down into 17 paragraphs, three headings, one caption, one page setup change and two contents/numbering changes. Three examples show mixed original values with percentages alongside the target font, size and spacing. For example, 11 pt (43%) and 12 pt (36%) appear beside 12 pt. Ten more examples are advertised.
4. **What remains.** Sequential heading numbering needs human review. The page reserves the exact location, rule, observed values and two file notes for the paid report. It also tells the student to refresh the contents in Word with F9, complete the title page and check for PDF font substitution.
5. **How it counts.** The expanded checklist links to the source guidelines and shows 24/100 before and 95/100 after across 23 checks. It distinguishes 11 of 14 unmet institutional rules from four of nine unmet, lower-weight product recommendations. It disclaims a university grade. One changed eligible block or section counts once, plus one each for added contents and page numbering. Lists, tables and short lines are excluded from this count. That exclusion says nothing about whether tables can be formatted.
6. **Purchase and recovery.** The card offers watermark-free Word and PDF for PLN 49.99, including one reformat within 14 days. It shows consent, Apple Pay, Google Pay, BLIK, Przelewy24, email confirmation and Stripe. A second purchase prompt says no re-upload is needed. There are code and coupon options, feedback, support, a repair/refund promise with 7- and 30-day conditions, an exact unpaid-file deletion time and a delete-now control.

**Avoid the ambiguity.** The same number 24 means both corrections and the original score. The expanded view also repeats the old score beneath the improved one. Fifteen findings, one manual check and two file notes are different units. Students should be able to tell what still needs their attention without decoding a score or opening checkout.

## What we have and where the gaps are

Compared with the local working tree, including pending edits. These are implementation findings. Release verification is tracked in [the plan](PLAN.md).

| Area | Already in Format My Work | Missing or worth adding |
|---|---|---|
| Results | Filename, current validated DOCX download, viewer, adjustment form and read-only summary. The worker validates and checks artifact hashes before publication. | A short outcome beside the download. Rename “Changes” to “Corrections applied: 0/10” and explain that Undo keeps this cumulative count. |
| Comparison | Original/formatted toggle, previous/next, zoom and Word pagination caveat. The viewer keeps the page number within bounds. | The same page number can show unrelated passages. Add a reflow explanation now. Investigate matching a heading or table across pages, then offer a paired view or mobile toggle. |
| Evidence | Grouped settings, sources down to guide block or note line, preset versions, conflict reasons, protected and unknown blocks, unmatched rules, unreadable guide pages, missing fonts and TOC advice. | Separate measured changes, already matching settings, skipped work and unverified items. Put actionable warnings above long settings lists. Show location and remedy without a paywall. |
| Formatting | Page, paragraph and heading formatting, captions, footnotes, bibliography, simple numbering and existing TOC handling. Table rules include visible border changes and distinct cell scopes. | Surface a table example when relevant. New TOC generation is required before release. A university template catalog is deferred. A guide upload is already an alternative to a catalog. |
| Revision | Natural-language adjustments rebuilt from the original, confirmed Undo, retry and retention of the last successful result. | Make these options obvious beside the finding they can address. No equivalent free-form revision control was visible on this Formatigo page. |
| Privacy and delivery | Same-browser bookmark, 24-hour expiry disclosed on upload, session deletion and editable DOCX. PDF is for preview. | Show the server expiry in local time on the result, explain bookmark limits there and offer tested support. Public PDF delivery, checkout, email fulfillment and commercial guarantees are separate product decisions. |

Evidence in [result layout](../apps/web/main.tsx), [summary](../apps/web/Summary.tsx), [viewer](../apps/web/Preview.tsx), [upload](../apps/web/Upload.tsx), [worker](../packages/server/src/worker.ts), [browser journey](../tests/browser.integration.ts) and [MVP scope](MVP.md).

## Before release — missing table of contents

Generate an editable Word table of contents when a guide or student requests one and it is absent. Use heading levels 1–3. Preserve existing contents, avoid duplicates and explain how to refresh in Word. Check the rendered PDF page numbers. A standalone `apa7` instruction selects the verified layout subset and does not by itself request a TOC. See P13j in [the plan](PLAN.md).

## What to investigate before release

| Priority | Investigation | Evidence to collect |
|---|---|---|
| Release gate | Can students trust the file? T01–T05, T08, T12 | Open synthetic outputs in desktop Word without repair. Compare Linux preview and Word for Arial substitution, Polish glyphs, chart fidelity, page breaks and fields. Verify visible grid-to-minimal borders, preserved cell values and merged layouts. Refresh TOC and Zotero. Deliberate content loss must block download. |
| Release gate | Does recovery work on the deployed stack? T06–T11, T13 | Exercise partial guides, conflicts, live synthetic analysis after resolving HTTP 429, budget denial, worker crash and renderer failure. Check retry, failed adjustment and Undo against the actual downloaded revision. Verify renderer isolation, cross-profile denial, expiry and deletion during processing. |
| Before changing the summary | Can we measure a correction? | Compare effective original and final properties including inherited styles and direct overrides. Test a no-op, three edits to one paragraph, a border-only table change and a protected table. Expect zero, one paragraph, one table and a skip respectively. Keep unknown values unverified. Recompute against the original after Undo. |
| Before launch | Can students interpret the result? | On desktop Safari and a narrow phone, ask students to identify the download, remaining manual work, source of a rule, how to revise and when files disappear. Include a warning-only result, long report and shifted page count. Check keyboard navigation and whether warnings are discoverable before download. |

## Recommended order

**First**, try this result header with synthetic data. Keep Download DOCX visible and the adjustment form nearby.

> **Your formatted DOCX is ready**<br>
> **2 items to review** · Refresh the contents in Word. Check the preview font substitution.<br>
> **Corrections applied: 0/10** · Initial formatting is complete.<br>
> View formatting details · Request changes · Download DOCX

Only show applicable warnings. For an unchanged result say “No formatting changes were applied” and explain why. Count distinct actionable findings separately from general limitations. Keep integrity failures in the blocked state. A successful validation can support a narrowly worded check statement. A blanket “0 words changed” needs its own defined comparison and evidence.

**Next**, show up to three verified examples with location, before, after and source, such as “Table 2 · full grid → top, header and bottom borders · guide page 4”. Link to the relevant preview only when the match is reliable. Never derive correction totals from rule counts or planned operations.

**Later**, evaluate thumbnails and a university catalog against student demand. Defer scoring and payments. The [release cases](ACCEPTANCE.md) remain unchanged.
