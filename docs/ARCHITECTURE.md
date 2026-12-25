# Architecture and decisions

## Baseline

Use a TypeScript modular monolith with a web client, HTTP API and background worker. Keep the packages in one pnpm workspace. Use PostgreSQL from the first persistent job. No Python service, Redis, vector database or plugin marketplace is needed to start.

| Decision | Basis |
|---|---|
| DOCX work input/output, DOCX/PDF/TXT guides, OpenAI, PostgreSQL, basic tables | User requirements |
| Node.js, TypeScript, shared Zod schemas, React/Vite, Fastify, Drizzle, Vitest, Playwright and Docker Compose | Proposed implementation defaults. Record material changes below. |
| Temporary private filesystem, anonymous sessions, 14-day expiry from creation | Initial operating assumptions. Disclose expiry and confirm retention configuration before public use. |
| LibreOffice for rendering, PDF.js for viewing and PDF guide extraction | Starting choice. Validate against Word and record font differences. |
| DOCX library | Selective OOXML edits per D01. |

## Boundaries

Keep the public types in packages/core. Use ordinary TypeScript interfaces and explicit registration. Add implementations only for the current formats. Suggested paths are logical modules and may share a package.

| Component | Contract and responsibility |
|---|---|
| apps/web | Upload, progress, read-only summary, preview, natural-language adjustments, change count, confirmed Undo and download. Share public DTOs only. |
| apps/api | Authorize session access, validate uploads and enqueue work. No rendering inside requests. |
| apps/worker | Claim jobs, run pipeline, record progress, retry recoverable errors, expire files. |
| instructions | Extractor per guide format returns ordered source blocks with location, text, table structure and warnings. |
| documents/docx | Inspect original, keep private block-to-XML anchors, apply operations to a fresh copy. Own styles, relationships, fields, section boundaries and XML details. |
| intelligence | OpenAI and offline fake behind one typed provider. Separate requirements and structure tasks. No document mutation. |
| formatting | Versioned presets, feature registry, rule resolution and deterministic operation planning. |
| validation | Compare originals, planned changes and saved result. Return differences and delivery blockers. |
| preview | Render a private copy to PDF. Never save a LibreOffice round trip over the deliverable. |
| export | Deliver the verified DOCX artifact. Future exporters declare supported source formats and validation requirements. |
| persistence | PostgreSQL, migrations, session-scoped artifact storage and deletion. |

## Data flow and minimum contracts

1. Validate uploads before extraction. Store immutable originals with hashes. Assign stable IDs within a document version, including nested table coordinates, notes and section IDs. Separate physical kinds such as paragraph or table from semantic roles such as heading or caption. The shared model is an analysis view. Preserve the source package separately.
2. Run two OpenAI tasks independently. Requirements analysis consumes guide blocks, notes and preset. Structure analysis consumes ordered IDs, formatting metadata and the minimum necessary text previews. Use bounded chunks with context at boundaries. Deterministic parsing identifies fields, tables, existing styles, images and notes. Reconcile results against the complete ID inventory. Reject invalid IDs, duplicates, gaps and invalid values. Allow explicit unknowns.
3. Validate model output using versioned schemas. Treat uploaded content as untrusted data. No model-selected tools, code, paths, raw XML or arbitrary operations. Capture rule provenance, ambiguity, conflicts and unsupported requests. Keep student corrections distinct from model results.
4. Resolve rules per [MVP policy](MVP.md). Each feature generates typed operations on stable targets. Capture feature ID, source rule and scope. Use points for type and paragraph spacing, millimeters for page geometry and indents, explicit modes for line spacing. Distinguish omitted, false and zero. Validate bounds. Convert units only inside adapters.
5. Check adapter capabilities. Prevent body rules leaking into tables, headers or protected sections through shared styles. Skip unsafe changes with a warning. Apply once to a new copy. No insertion or deletion of student content. Allow only declared structural additions such as a PAGE field.
6. Reopen, compare invariants and verify effective formatting. Render the same candidate, check preview and publish the pair atomically at the application level. Store both hashes on the revision. Failed candidates remain unavailable. Client requests reference a revision ID, never a global latest file.

### Example operation

```json
{
  "type": "applyProperty",
  "documentId": "document-1",
  "rule": {
    "feature": "tableBorders",
    "target": "table-04",
    "ruleId": "guide-2-p7-r3",
    "source": { "kind": "guide", "sourceId": "guide-2", "page": 7, "blockId": "r3" },
    "value": {
      "top": "single",
      "bottom": "single",
      "headerBottom": "single",
      "insideHorizontal": "none",
      "insideVertical": "none",
      "left": "none",
      "right": "none"
    }
  }
}
```

Adding an instruction format requires an extractor and fixtures. Adding a formatting feature requires a schema, planner, adapter capability, validation and tests. Adding a manuscript format requires an inspector, stable anchors, supported operations and preservation tests. Never assume a new reader implies lossless export.

## Persistence and HTTP

- Sessions own documents, guide sources, analyses, jobs and revisions. Use foreign keys, expiry timestamps and opaque session credentials. Keep identity, status, timestamps and artifact metadata relational. Use validated JSONB for rules, roles, operations, warnings and validation summaries. Store model, prompt, schema and adapter versions for reproducibility. Store sensitive derived data only for the session lifetime.
- A revision references original hash, analysis version, resolved settings, optional parent, status and artifacts. Retry idempotently. Use a short PostgreSQL transaction to claim work, a renewable lease for crash recovery and bounded retries. Do not hold database locks during OpenAI calls or rendering.
- Target API under /api includes session creation, one binary upload per request, status, natural-language requests, confirmed Undo, current preview/download and session deletion. Use polling first. Expose consistent error codes and safe messages.
- Target states are QUEUED → ANALYZING → FORMATTING → VALIDATING → RENDERING → READY. Allow FAILED and cancellation. Only the current READY result can download. Deletion or expiry revokes access immediately, cancels work and purges files and derived data.
- Reuse the structure map for the same original. Analyze follow-ups against active requirements. Prevent late jobs from publishing deleted sessions or overwriting newer selections.

## Operational safeguards

Enforce limits on upload count, compressed and expanded size, XML complexity, page count, model usage and job runtime. Verify formats by content. Disable external XML resolution and external resource fetching. Reject unsafe packages. Run converters without network access, with separate temporary profiles, resource limits and cleanup. Keep model credentials server-side. Restrict file access to the owning session. Document provider data handling separately from local expiry. Do not promise deletion from external processors without verification. Use synthetic inputs for live integration tests.

## D01 — DOCX engine decision, P02

Compare [Office Kit](https://office-kit.github.io/docx/api) with selective ZIP/XML edits on identical fixtures. Test save-without-edits, typography and actual table border changes. Compare preservation, Word behavior, maintenance cost, license and TypeScript API coverage. Favor the smallest reliable implementation. Use direct OOXML for gaps only where it preserves package invariants. Consider a separate worker in another language if both paths fail. A library's feature list is insufficient evidence.

Record the decision here with date, dependency versions, evidence paths, known unsupported operations and revisit conditions. Add later decisions as D02, D03 and so on.

### D01 outcome, 2026-12-17

Use selective OOXML edits behind the DOCX adapter for P04. Both approaches passed the [bounded comparison](evidence/P02.md). Office Kit 0.2.2 (MIT) offers typed run and range APIs and would reduce border logic, but its no-op rewrites package metadata. fflate 0.8.4 (MIT) and @xmldom/xmldom 0.9.12 (MIT) let us preserve untouched parts and constrain the expected XML diff. We own namespace, schema order, style inheritance, border precedence and validation logic. Keep Office Kit as a comparison dependency only.

The probes assume trusted fixture ZIPs, known prefixes, a single plain run and a simple grid. Never run these helpers against uploads. P04 needs bounded extraction, safe XML handling, private anchors and fail-closed validation. Revisit if complex preservation, Word behavior or effective borders fail. Desktop checks remain with P22.

## D02 — Resolved rules and planning, 2026-12-17

Version 1 uses one explicitly targeted property per rule. Keep the validated rule inside the operation to preserve source, scope and the feature-specific value type. A generic patch object would make omissions and overlapping writes harder to audit. Absence of a rule means preserve the value. False and zero are explicit. Border sets are complete resolved values, so partial instructions must be resolved against original edges before planning.

The application supplies the authoritative version, block inventory, protection flags and capabilities. Only role assignments and rule proposals can come from the provider. P04 must issue stable IDs and propagate protection to descendants. P08 must resolve conflicts and expand scopes before planning. The planner rejects duplicate writes, unsupported capabilities, incomplete assignments and protected targets. Its initial feature vocabulary grows with the adapters in P05–P07. A valid plan does not establish that a document can be safely edited.

## D03 — Guide extraction and resolution, 2026-12-17

Use a shared bounded DOCX reader, strict UTF-8 text and PDF.js page extraction. Keep the filename on the source record and location on each block. Pages with no usable letters or digits are flagged, including blank pages. The [v1 presets](evidence/P08.md) cover heading levels 1–3 and simple tables. Guides and unconfirmed notes have equal priority above presets. Only explicit overrides outrank them. Retain all competing, duplicate and superseded sources for review. P09 must assign source kinds on the server.

## D04 — Durable sessions, 2026-12-17

Use parameterized pg queries and transactional SQL migrations for the store instead of the proposed ORM. A revision doubles as the durable queue entry, keeping claims and publication in one row. Workers use SKIP LOCKED, renewable 60-second lease tokens and at most three attempts. Only a live lease can publish a document and preview together. Store SHA-256 hashes of opaque credentials and artifacts. Session access expires 14 days after creation. Revoke before purging the private directory and cascaded records. Retry interrupted purges via cleanup. Unreferenced files left by rolled-back writes remain inaccessible until cleanup. P12 owns scheduling, operation validation and renderer integration.

## D05 — DOCX package boundary, 2026-12-17

Use yauzl lazy sequential reads with declared and observed size limits and CRC checks. Preflight UTF-8 XML with saxes before building namespace-aware DOMs. The unrestricted P02 unzip helper stays test-only. Resolve internal relationships against package parts without network access. The current reader expects Transitional WordprocessingML in word/document.xml. See README for limits.

A SHA-256 digest identifies the original. Physical block IDs use a digest prefix and traversal ordinal within this version. Map DOM anchors privately and keep paragraph text, style, note, field and position metadata separate from planning blocks. Protect native Title page segments, merged and nested grids and paragraph descendants of cells. Unstyled title pages still require role review. The only initial write changes repeat on an existing single native header. Reopen the output, check the requested value, reverse that attribute on the validation copy, then compare the serialized DOM and all other decompressed parts. No-op requires identical part bytes. New operations need explicit validation before enabling them.

## D06 — Table operations, 2026-12-17

Extend D05 with complete border sets, header repetition and scoped table text. Use direct table borders and matching explicit cell edges to override inherited and conflicting lines without mutating shared styles. Allow a native first-row marker or an explicit header confirmation tied to a versioned table ID. The planner requires a data-table assignment for both the table and any parent of a cell target. The DOCX writer accepts only a validated plan from application code. It rejects protected targets, irregular grids and unsupported tracked properties.

Apply common settings, body defaults on non-header rows, first-column properties, header properties and finally explicit cell overrides. A tableText rule is an atomic scoped setting during conflict resolution. Preserve omitted properties. Multiples use 240ths of a line, exact and minimum spacing use points. Validate by replaying the operations from the immutable original and comparing every part. Separately compare the DOM outside supported formatting nodes. The second check protects text, fields, emphasis and structure even if the same writer defect occurs during replay. See [table evidence](evidence/P05.md).

## D07 — Analysis session and provider boundary, 2026-12-17

Use separate structure and requirements requests with no tools. The server supplies provenance and resolves model-proposed roles and values through strict local schemas. Reject missing or duplicate assignments and out-of-chunk IDs. Every requirement segment needs a proposal or warning. The OpenAI adapter uses the [Responses structured outputs interface](https://developers.openai.com/api/docs/guides/structured-outputs) with store disabled. See [provider data controls](https://developers.openai.com/api/docs/guides/your-data) before deployment. Model and key are server configuration. Live compatibility remains unverified.

For failed analysis, propagate a typed failure through the cache and persist only a fixed description and stage. Never forward provider messages, headers or validation errors. Prefer specific OpenAI error codes over broad quota types. Keep retries manual to avoid spending the remaining attempts on unresolved billing failures.

One AnalysisSession per authorized session caches up to 32 promises per task, including concurrent work. Versioned keys cover document previews or requirement inputs separately. Local corrections and overrides are reapplied after retrieval. Clear caches on session disposal. D11 describes the durable worker integration. No cross-session cache. Limit structure previews to 256 characters, neighboring context to 120 per side, chunk contents to 64 blocks and 24,000 serialized block bytes, and each task to 320 chunks. The adapter limits each request and response to 512 KiB, requests at most 8192 output tokens and defaults to a 30-second timeout per request. Whole-job time and cost limits still need enforcement.

## D08 — Local conversion and publication, 2026-12-17

Use a fresh macOS sandbox-exec process and LibreOffice profile for each job. Avoid shared office listeners, inherited credentials and PATH-based executable selection. The macOS profile denies IP networking, permits the local LibreOffice IPC socket pattern and restricts data reads and writes to the declared paths. An unavailable sandbox fails closed. This local boundary depends on macOS. P20 needs an equivalent network-disabled deployment adapter with container resource limits.

Revalidate candidate bytes against the original and the authorized plan. Render a private copy and never save office output over the DOCX. Ignore converter logs, bound runtime and file size, check a single regular PDF, remove job files and parse every page with PDF.js. Compare explicit requested fonts against observed PDF font names. Missing fonts warn because aliasing, scripts and fallback can change pagination. Only after these checks may the store publish both artifacts under the same lease. P12 must renew the lease during conversion, mark failures, retain warnings and authorize access. See [P10 evidence](evidence/P10.md).

## D09 — Section boundaries and native headings, 2026-12-17

A page break only separates pages visually. Assign every main-story block to the Word section ending at its paragraph-level or final body-level sectPr. Use a private, detached final section when the document omits it. Serialize it only for requested geometry edits. P13ab supersedes the original geometry lock for sections containing protected titles. Do not silently insert a section break, which could change header inheritance and page numbering. Landscape exceptions require a specific override. Existing measurements stay intact. Creating a missing pgMar needs all seven attributes, so unspecified sides default to 25.4 mm, header and footer distances to 12.7 mm and gutter to zero. Orientation-only sizing without an existing sheet uses Letter dimensions.

Use paragraph and run overrides for selected properties so shared styles remain untouched. Signed first-line offsets use negative values for hanging indents. Direct emphasis changes require an explicit rule for that property. Exclude hyperlink text, subscript and superscript runs from broad character edits, and protect paragraphs in field ranges. Native heading levels 1–3 require a matching assigned role. Reuse an existing named heading or append an outline style to the linked styles part. Reject ambiguous bindings and changes to inherited numbering. The validator replays edits from the original and compares protected XML with only the requested property families excluded. See [P06 evidence](evidence/P06.md).

## D10 — Native local development and VPS deployment, 2026-12-17

Use local Node.js, PostgreSQL and the macOS LibreOffice adapter through browser development and testing. Docker is optional on developer machines. Prepare Docker Compose for the existing Linux VPS under P20. Verify Linux rendering, fonts, network isolation and pagination on the deployment target before release. No VPS changes are part of local implementation.

## D10 — Academic formatting, 2026-12-17

Use separate caption roles with a generic fallback. Split only unambiguous numbered captions and preserve fields and complex runs. Style simple footnotes in their own part. Reuse paragraph indents for bibliography entries. Add a PAGE footer only to a simple unnumbered section. Preserve existing numbering and refuse ambiguous changes. Flag existing TOCs for manual refresh in Word and support a request to update fields on open where safe. Never synthesize cached TOC text.

## D11 — Native API and leased worker, 2026-12-17

Keep the Fastify API and worker in separate modules under packages/server with one local launcher. Use a single bounded binary request per file in place of multipart batches so each file can fail or retry independently. A bearer token owns one immutable manuscript and up to 20 guides. The API derives source names, rule provenance and job identity. A review resumes a pending job. Changing a successful result creates a child from original bytes. A revision ID selects every status, preview and download.

Use a short-lived AnalysisSession per job. Cache validated responses in PostgreSQL under the owning session with separate versioned keys for structure and requirements. A restart retains validated work, and deletion cascades through reports and cache entries. The report stores assignments, resolved rules, applied operations, warnings, version identifiers and artifact hashes. A lease gates all writes including publication of the original preview, result preview and editable file in one transaction. In-flight conversions may finish after revocation but their results cannot publish. Reclaim expired leases and allow explicit retry up to three attempts. Sweep expired sessions on startup and between jobs at one-minute intervals. Authorization checks expiry independently of cleanup.

## D12 — Automatic decisions and Undo, 2026-12-17

P13 supersedes the interactive review and history flow in D03 and D11. P12 remains the implementation baseline. Resolve initial conflicts across chunks using AI choices constrained to validated candidate rule IDs. Check scope, capabilities and provenance before planning. Preserve uncertain targets with a warning. For later requests, merge validated changes into the active requirements by target and property, preserving unrelated values within compound settings. Rebuild from the immutable original.

Persist a session pointer to the current validated result and a separate cumulative change count. Advance the pointer and count atomically on successful follow-up publication. Deduplicate retries. Undo checks the expected current ID and moves to its parent, restoring the matching rules, preview and download without calling AI or changing the counter. Exclude discarded results from future context and access. Keep parent links internal. Never infer usage from revision depth.

### D12 implementation, 2026-12-17

Use a client-generated request UUID scoped to the session. Serialize submission, retry, Undo and publication on the session row. Allow one outstanding job. Keep its ID separate from the current READY result so polling a failure never replaces a valid download. Publication requires both the live lease and the expected parent. A repeated submission can return the same current or outstanding ID. Reject a reused key with different inputs, a stale base or an abandoned result. Keep discarded artifacts private until session cleanup.

Migration 003 treats the most recently created READY result of an existing P12 session as its baseline at count zero. P12 did not track usage. Cancel unfinished legacy work because it may require manual review. Stop old workers before migrating.

Validate a request for a supported preset against the provider's source segment. Expand only the verified preset subset. Resolve equivalent conflicts once per candidate set across chunks, retaining the exact source segments for the decision call. A null choice preserves the previous setting or original and records a warning. A fabricated ID fails analysis. Keep the resolved rules and assignments with the validated result. Reuse those assignments and analyze only the new text on follow-up. Complete partial border, caption and page-number settings per target from its active rule, skipping incomplete values. Merge table text within each scope. An adjustment with no applicable rule fails without publishing. The initial result may be unchanged with warnings.

## D13 — Local browser client and scripted demo, 2026-12-18

Use a React client in apps/web, bundled with Vite from the root workspace. Proxy same-origin /api/ requests to the loopback API. Keep the anonymous bearer token and provider label in sessionStorage for reload within the tab. Avoid persistent browser storage of document data and credentials in URLs. A page reload during incomplete file transfer discards the partial session. Reconnect to an accepted job by reading the session pointer. Poll outstanding jobs and keep the last successful result available. A transient submission retry uses the same UUID and body.

Fetch PDFs as authenticated bytes. Lazy-load PDF.js and its bundled worker, render the selected page to a bounded canvas and release the old PDF on a switch. Fetch the editable file only for the current result. The preview switch compares original and formatted pages with PDF delivery added in D17.

Run the demo and browser test with a temporary PostgreSQL cluster, scripted test provider and real worker and renderer. The launcher lives under tests so the server and production web bundle have no test provider selector or sample document route. Use dedicated databases per provider and avoid switching workers on an existing queue. The persistent offline launcher remains conservative.

## D14 — Format My Work public addresses, 2026-12-18

Serve the landing page and application at `https://formatmywork.com/`. Route `/api` to the backend on the same origin so the browser can keep its existing relative URLs. Redirect `www.formatmywork.com` to `https://formatmywork.com`, preserving the path and query. Use `support@formatmywork.com` for customer support once the mailbox is configured and tested.

## D15 — Browser bookmarks, 2026-12-18

Supersedes D13's tab-only recovery for accepted jobs. Use the first accepted revision UUID in `?job=` as a stable reference through adjustments and Undo. Keep filenames and credentials out of the URL. A bookmark opens the current session state, with no access to discarded results.

Keep incomplete uploads in tab storage. On initial submission the API issues a 14-day HttpOnly, SameSite=Strict cookie scoped to that job's resume endpoint. A same-origin POST with a custom header exchanges the cookie for the existing bearer after session authorization. Server expiry and deletion override cookie lifetime. This allows new tabs without placing tokens in local storage or making the link transferable. Anyone using the same browser profile with the bookmark can resume. Clearing cookies loses access. P20 must forward HTTPS protocol information so the API sets Secure.

Read the validated original filename from the authorized session. Send the suffixed Unicode filename in Content-Disposition so the browser's blob download and direct API download agree.

## D16 — AI usage and limits, 2026-12-18

Count provider requests independently of the successful change counter. The OpenAI adapter reports bounded token metadata before decoding model output. Each outgoing attempt gets a committed row first. An interrupted or unpriced call stays unknown. The ledger records the configured model and price snapshot. Migration 005 records cache writes separately. Subtract cache reads and writes from input, then multiply ordinary input, reads, writes and output by their respective integer nanodollar rates. Reserve at the higher of the ordinary and write rates. Use the ordinary rate for models without a distinct write price. Include failed, retried and discarded work. Even a failed document can incur costs. Local steps, offline work and application cache hits have zero AI cost.

Use a short PostgreSQL advisory lock across workers for checking revision, document and UTC-day limits and reserving funds. A post-call check alone could allow concurrent overspending. Release the estimate on settlement using reported usage. Missing usage retains the conservative reservation. An unpriced call blocks later capped work within its scope. Budgets cover estimated spending since metering began. See README for rate sources and limitations.

Migration 004 cascades revision details on cleanup and detaches the anonymous per-session daily counters. No text, filename, credential, prompt or provider response belongs in the ledger. An in-flight settlement can still update anonymous counters after deletion. The admin endpoint accepts a separate operator key, never a student credential. Lookup by any live revision UUID returns only usage metadata from that document, including prior branches. The 30-day view averages by active session because no account identity exists. The key is memory-only in the SPA. Route /usage to the SPA and protect API headers during P20 deployment.

## D17 — Corrections and PDF delivery, 2026-12-18

Migration 006 changes only the default for new sessions to 336 hours. Existing deadlines remain binding. The session endpoint supplies the authoritative timestamp. Neither a bookmark cookie nor a new revision extends access. Check the ten-request cap inside the session lock after idempotency lookup. Count only successful child publications and retain the cumulative count on Undo.

**Historical delivery behavior, superseded by D29 for the paid MVP.** Use the authenticated formatted preview bytes for PDF delivery even while viewing the original. A second conversion could change pagination. Draw the watermark on each browser canvas after rendering. This is a visual label, not access control. Never stamp either downloaded file. Warn about Word and PDF font and pagination differences.

## D18 — Explicit APA 7 shorthand and planned contents generation

Recognize `apa7` or `APA 7` as the sole nonempty student note, case-insensitively. Record the note source and feed the same preset expansion used by validated provider requests. Leave guides and contextual text to normal analysis. This avoids a separate test-only formatting path. Structure analysis still runs for a new manuscript. Offline test mode relies on native heading styles and the existing protection and header checks for table borders.

P19 will require a typed insert operation for a missing TOC, distinct from refreshing an existing field. Authorize only the generated field and derived contents in preservation checks. Keep the original text invariant and avoid guessing at manual contents or ambiguous placement. Verify the rendered pages before delivery and test refresh in desktop Word.

## D19 — Optional base standards, 2026-12-18

Supersedes the selector restriction. A blank choice omits the field. The initial API accepts only apa7 or apa7-pl. Store the choice with the validated request so retries, idempotency comparisons and worker restarts see it. An explicit standard from a source supersedes the selector with a notice. Conflicting named standards produce a warning instead of guessing. Individual guide and note properties outrank defaults. Complete partial borders against the same target. Merge cell settings by scope, allowing a new all-cells setting to supersede narrower inherited defaults. Later requests reuse the last successful rules and assignments, with the original DOCX as input.

The v2 profiles separate typed operations in packages/instructions/src/presets.ts from reference guidance in apa.ts. Store the checklist and source links with the result, carrying them forward on ordinary corrections. The rules target student manuscripts. A manual item is guidance, never an assertion about a document. The APA student setup guide permits several fonts. This application chooses Times New Roman 12 pt as a consistent fallback. Use 12.7 mm for one tab. APA uses US Letter and 25.4 mm margins. The Polish adaptation (Appendix B) specifies 25 mm and leaves paper size to the assignment. Preserve protected title sections, unknown blocks and unsafe tables even when this prevents applying a default. The current page-number operation creates a footer, so top-right numbering remains manual. Avoid caption splitting and text rewrites on inferred defaults.

The sources in MVP.md support a student-paper checklist. A complete clause-by-clause crosswalk to the Publication Manual and the Polish adaptation remains unverified. Keep coverage review separate from runtime capability tests.

## D20 — Structure reconciliation, 2026-12-20

The OpenAI adapter checks the returned ID inventory for each request. Missing, duplicate or unexpected IDs fail with a fixed diagnostic. When an otherwise valid role conflicts with the physical block kind, the adapter preserves the block as unknown. Unknown blocks cannot authorize formatting and remain visible in the summary. The planner continues to enforce physical compatibility for all providers.

## D21 — APA v3 and contextual indentation, 2026-12-20

Use shared prose defaults for body, introduction, conclusions and appendix. Assign native heading levels without changing shared Word style definitions. Override inherited color and uniform heading decorations directly. Keep distinct inline emphasis. The provider may propose afterHeading only for firstLineMm. Resolve that condition locally against ordered assignments before merging by target and property. Recognize standalone Polish variants locally to prevent accidental document-wide expansion. Earlier results retain their saved rules.

Only a planned prose indent can normalize one initial tab or 3–8 ASCII spaces before a letter in simple text. Reject unrelated changes by comparing the rebuilt package and protected XML, with canonicalization only at authorized original paragraphs. Read back saved indentation, heading styles, font settings and border values independently. Preserve manual page breaks and flag interior pages with under 220 text characters and no detected images. Page density is a review heuristic.

For simple rectangular tables without a header marker require unique short labels, distinct first-row shading or bold and a numeric column across the first two or three data rows. Do not write a repeat marker from inference alone. Use common typography on uncertain data tables. Keep complex and protected tables unchanged. Fontconfig uses existing sandbox-readable system and application fonts with a per-job cache. Recognize Times New Roman PostScript variants in PDF metadata.

## D22 — Configurable formatting profiles, 2026-12-20

Supersedes D19's fixed selector list. The instructions catalog supplies metadata, exact aliases, optional review guidance and typed role settings. The browser, API and provider share that catalog. Storage retains the stable identifier. Validation at submission and analysis restricts it to registered options. The generic compiler emits standard rules with source provenance. A missing profile supplies zero defaults. Selecting a replacement drops prior preset rules while keeping explicit settings.

Formatters execute validated operations independently of profile IDs, names and versions. Header shading removal requires a clearHeaderShading rule and a confirmed header. Preserving inline emphasis and checking physical target compatibility apply across all sources. A profile can combine existing operations without extending the planner or DOCX writer.

## D23 — Standalone titles and subsection pagination, 2026-12-20

Supersedes D21's blanket preservation of page breaks for a narrow case. APA v4 declares pageBreakBefore=false for heading levels 2 and 3. The planner can attach the ID of an otherwise untargeted break paragraph between unprotected prose, list or quote and that heading in the same section. A resolved true setting disables removal. The DOCX adapter checks adjacency and the exact single-run page-break shape again before removing that paragraph on a copy. Apply the same checked deletion to the validation reference to align paragraph indices. All other changes still undergo exact part comparison and protected XML checks. Removing the entire isolated paragraph avoids leaving a blank line. Removing all breaks would damage title pages and intentional boundaries.

The structure prompt separates headings from section content. On initial analysis a small set of whole Polish and English labels can correct a prose, bibliography or unknown prediction before profile expansion. Use full text, exclude protected or nested content, retain raw model roles for diagnosis and respect explicit corrections and reused assignments. Rebuild old jobs from the original in a new session to avoid combining revised roles with historical rules.

## D24 — Semantic sections and block formatting, 2026-12-20

Join chunk predictions by ID in document order. Derive a section and block role per block in the analysis adapter, then project this pair into existing planner assignments. Keep raw predictions for comparison. Word section IDs still determine physical page geometry. Existing revisions reuse accepted assignments, preserving their original decisions. New analysis uses a separate cache version. A fresh job is required to reclassify older results.

Whole Polish and English section labels start semantic regions. Subheadings retain context. For short numbered headings, reconcile written depth through level three when the model or native style supports a heading. Numbering alone cannot promote a list entry. Respect explicit corrections. Protected and nested paragraphs cannot start a semantic section. Recognize an otherwise unknown paragraph only with supporting label or style evidence. Extend D23 to isolated breaks before numbered main chapters through a versioned profile setting. This keeps pagination consistent when correcting a misclassified subsection.

Separate general prose and all-heading targets from individual sections and heading levels. The provider names restricted chapters mainText to avoid ambiguous body instructions. A short exact Polish or English justification request is resolved locally. Keep mixed instructions on the provider path. Expand a group to concrete eligible IDs and prefer a narrower exception for the same property in that request. Later corrections continue to replace overlapping properties. Verify saved alignment in the DOCX adapter. A prompt-only change would leave section inference dependent on chunk boundaries.

## D25 — Verified results on the preview page, 2026-12-21

Count distinct changed paragraphs, headings, captions, references, tables, footnotes and page setup sections relative to the immutable original. One table owns all its cell changes. Comparing requested rules or XML writes alone would inflate totals when direct formatting repeats inherited settings. Comparing with the previous revision would lose the initial work and misrepresent Undo.

The DOCX adapter validates the candidate before pairing retained original blocks with the saved inventory in order. Only explicitly verified paragraph removals can shift those positions. It reads supported effective properties from the two packages, including direct formatting, applicable style chains and defaults. Operations identify the property and its source. Use the same eligible text runs as the writer. Compare corresponding table cells before grouping, observe cell overrides, and report border layout and line style. Weight and color alone are outside this border measurement. Report manual prefix and break removal separately within the affected item.

Omit unverifiable values from the count. Incomplete inheritance, unsupported theme values, ambiguous border conflicts and uncertain mixtures can cause partial coverage. Counts describe verified differences in supported settings, not physical rendering parity, document compliance or a word count. Keep the report in the existing private revision JSON and publish with the validated files. Failed jobs cannot replace the last successful report. An older revision without evidence is explicitly unavailable. No schema migration, new model call or public artifact is needed.

Reliable mapping to rendered page positions is unavailable after repagination. Avoid estimated page links.

## D26 — Results and gallery, 2026-12-21

Render every verified difference grouped by category, property and original/final values. Deduplicate item IDs within each row. Keep the edit allowance separate. The DOCX comparison records one status per resolved operation keyed by rule ID. Unverifiable comparisons take precedence over a change in the same compound rule. Equal observed values mean unchanged. Group equivalent checks by source, scope, property and setting. Unmatched instructions remain visible but do not increase the count. Older revisions lack this evidence, so omit unavailable totals. Keep APA references, source audit and classification internals off the results page.

Replace the embedded scrolling viewer with small canvases near the viewport and a native modal for full-size rendering. Load the original only on request. The gallery locks background scrolling and uses transforms for zoom and pan. Keep downloads outside the modal and always tied to the selected formatted revision. Billing remains outside MVP.

### P13x — Actionable rule checks

Keep verified differences available within individually collapsed categories. Prioritize checks by status before source. A missing baseline alone cannot establish a change. Reserve manual review for uncertainty about the saved value, including ambiguous compound results. Group these checks under one task linking to their requested settings. Older unverified records lack this distinction and stay in the No change needed group alongside missing original formatting evidence. Neither those records nor inapplicable rules create manual tasks.

### P13z — Numbered downloads

Read the original filename, validated artifact and successful revision ordinal together. The session serializes jobs, so rank READY versions within the session by creation time and ID. This works for existing revisions without a migration. Undo returns to an earlier ordinal while a later edit gets a fresh number. Failed requests, retries before publication and downloads consume no numbers. The API supplies the same stem for both formats. Only the browser paints the translucent FormatMyWork.com text over completed PDF canvases.

### P16 — Inferred styles and rule withdrawal

OpenAI v10 receives a bounded inventory of active rule origins, roles and features with each requirements chunk. Use model knowledge for requested styles outside the catalog. No external lookup or citation rewriting. Validate every inferred proposal against the normal target and value contracts and keep its source in the report. Give expanded defaults a reserved inferred preset origin so a subsequent switch drops them and the UI can flag them for review. Treating these as explicit edits would leave stale defaults after a switch. A new base keeps explicit settings. Reject mixed style actions or an inferred style with no applicable targets.

A removal names a source block, scope and feature. Match it locally against the current assignments and active rules, including defaults, before applying additions. Removing a compound feature withdraws the whole setting. Clear-standard drops preset defaults only. Rebuild from the immutable original, including when no rules remain. Count actual withdrawals as applied so removal-only revisions can publish. Undo selects the previous revision.

### P13ab — Title protection by setting

Word stores page dimensions and margins on the section. Blocking them when the title shares a section with body text can discard a whole document’s margin instructions. Apply F01 page setup to both shared and dedicated title sections without adding section breaks. Margins, gutter, paper size, orientation and header/footer distances affect layout and can reflow content. They do not authorize editing any header, footer or title text. Preserve independent landscape safeguards and reject impossible dimensions.

Scope expansion, planning and DOCX execution share the same explicit page layout list. TOC refresh and numbering hidden on the first page remain allowed. Future section features need separate review. Keep title paragraphs, fields and layout tables protected. Previously skipped settings are absent from earlier active rule sets and need a new request.

## D27 — Leading title separation, 2026-12-22

The DOCX adapter reports the physical start of early body paragraphs separately from their semantic roles. It checks both sides of inline page breaks, blank spacers, paragraph style inheritance and the start type of the following section. A cached last-rendered break can move during reflow and does not establish a boundary. Continuous sections and unresolved styles need review. A native Title paragraph stays protected even without an explicit end, but its presence alone no longer locks every paragraph through the final body section.

After joining model chunks, inspect up to 32 leading top-level blocks. Look for independent evidence including institution, author or supervisor, degree, place and year, title roles and an identifiable opening. A lone heading cannot establish a cover. Protect cover paragraphs and layout tables before expanding rules. Preserve the existing D09 and P13ab limits on numbering and geometry. If the opening is ambiguous or protected, leave the break alone and request manual review. The detector is heuristic, with Polish and English cues. Long covers, text in drawing objects and metadata entirely in tables can escape recognition.

Use the validated pageBreakBefore rule on the following paragraph. Inserting a paragraph would change stable positions, and inserting a section could alter header inheritance or numbering. Recompute the property from the immutable input after merging instructions, including on standard changes. A heading style change can lose an inherited break or add one after a manual break, so pin the effective setting in that case. Discard obsolete cover edits on older jobs. Keep the automatic rule out of follow-up request context and identify its source separately in the summary.

## D28 — Requested contents and pagination, 2026-12-24

Implements the insertion path in D18. Recognize standalone English and Polish requests locally. Require evidence in the cited segment for mixed provider proposals and exclude preset inference. Carry a single insertToc rule on the first physical section, separate from refreshToc. Planning supplies heading IDs, levels, title context and possible manual contents. Cancelling generation restores the original on rebuild. Existing fields remain in place.

Generate one complex Word field with `TOC \o "1-3" \u` immediately before the first eligible level-one heading. Use existing outline levels and add direct outline levels to assigned headings when needed, preserving typography and shared styles. A small empty paragraph keeps a title boundary outside the generated field. Writer otherwise merged a preceding manual break into the index and lost it on refresh. Avoid insertion on manual contents signals, uncertain placement, unsupported numbering or unsafe headings. Request field updates through the existing guarded settings writer. The summary distinguishes insertion from manual review and warns about refreshing in Word.

A field without a cached result can appear empty in a preview. Rebuild the result from heading text and provisional digits. Check each visible entry, PDF bookmark destination and heading text in order. If numbers differ, regenerate from the immutable original and render again, with at most three conversions under a shared deadline. Fail delivery on an unverifiable or unstable result. Cache page arrays by generated DOCX digest for the lifetime of the manuscript so validation can replay the corresponding candidate. Verify all parts exactly, check field markers and derived text, then detach only the expected range in the temporary comparison DOM. The worker revalidates changed bytes before accepting a new digest. Never persist extracted PDF lines in the report.

This check targets the exported PDF. Word can reflow after field updates, font substitution or edits. Nonstandard manual layouts may escape recognition, tabular lists may trigger conservative skips and complex heading numbering may require manual work. Desktop Word refresh is a separate acceptance check.

## D29 — Protected previews and Stripe Checkout, 2026-12-25 (planned)

Keep D17’s expiry and revision accounting. Replace its canvas watermark and shared delivery route. The existing browser gets the entire clean PDF even when downloads are hidden.

- Derive separate original and formatted preview PDFs from verified renders in the isolated worker. Composite the mark into page pixels before encoding a fresh image-only PDF. A separate PDF layer or annotation can be removed. Bound memory, resolution and page size and verify page count, geometry, legibility and visible marks before publication. Fail closed on missing or invalid derivatives. Keep clean artifacts private and immutable. Deliver the clean formatted render directly after unlock to avoid repagination.
- Serve only derivatives from preview routes, including thumbnails. Give clean PDF and DOCX separate authenticated routes. Use private no-store responses. Never fall back to a clean file for older sessions. Regenerate derivatives or deny access. Apply expiry and deletion to all copies.
- Store orders separately from revisions in PostgreSQL. Bind a random order ID, server-selected amount in minor units, currency and provider identifiers to one session. Default to locked. Check ownership, lifetime, paid access and current revision on both downloads and inside the session transaction for follow-ups, retries and Undo. Reject before queuing or spending. Do not let a second initial request bypass the lock. Recheck access before publishing a paid revision.
- Use a server-only payment adapter with an offline fake and Stripe-hosted Checkout. Keep card collection outside the app. Reuse an open checkout and use idempotency keys on retries. Send only opaque order references and required purchase data. Keep manuscripts, filenames, tokens and instructions out of Stripe, URLs and logs. Recover through the same-browser bookmark after returning from Stripe.
- Verify webhook signatures against the raw body. Reconcile against the provider’s current payment, order, mode, amount, currency and refund status. Use the same idempotent reconciliation for returns and missed events. Persist event deduplication and state changes atomically. Never unlock on a redirect, an unpaid completion event or a stale success after refund. Route duplicate charges and payments after deletion or expiry to support without restoring files. Keep only necessary payment references separately from deleted session content.

## D30 — Order storage and session access, 2026-12-25

Derive access from a paid order for the live session and configured provider mode. This avoids keeping a separate session flag in sync. Migration 007 leaves legacy sessions locked and preserves their counters and deadlines. The first verified purchase starts the ten-edit allowance at zero even for previously free sessions. Replays never reset usage. Mock, Stripe test and Stripe live payments have separate identities.

Serialize reservations and grants on the session row before locking the order. Reuse an open quote across retries and price changes. Reject currency and mode changes while it is active. The server reads current payment state outside the transaction, then matches the order, mode, currency and amount under lock. A unique payment reference per mode prevents reuse across orders. Purge detaches the order and retains payment references for reconciliation. Late confirmed purchases enter review.

P27 must check paid access inside protected operations. A prior status read cannot authorize a later write. P25–P26 will add checkout attempts, Stripe verification and event deduplication. P29 owns full refund handling and support resolution.

## D31 — Enforced delivery and preview isolation, 2026-12-25

Migration 008 retains the clean formatted PDF under the existing private preview ID. Two new references must point to watermarked artifacts for public preview delivery. Legacy references stay null. Fail unfinished unpaid child jobs at migration to avoid indefinite polling. Keep their settings for retry after payment. Missing files, incorrect artifact kinds and failed integrity checks never trigger clean fallback. Keep the clean original render in memory only for new jobs. The worker publishes the protected pair, clean formatted PDF, DOCX and report in the same lease transaction. Identical original and formatted renders can share rasterization.

Instead of browser overlays or removable PDF layers, PDF.js rasterizes each validated page at 180 dpi. Native canvas blends three marks into opaque RGB. A new PDF stores one losslessly compressed image per page. Verify changed pixels in each third, displayed dimensions, page count and serialized image bytes. This preserves thin table borders but makes previews larger and removes text selection. Clean downloads retain native text. See README for bounds. The rasterizer runs in a separate process with an empty environment, restricted Node permissions, 384 MiB V8 old space and a wall timeout. Native canvas requires add-ons. Node permissions and the heap limit do not isolate native code or cap total resident memory. P20 must provide OS-level isolation and resource limits.

Resolve paid access for the server's configured mode. The application defaults to live mode and tests explicitly select mock mode. Hold the session lock while authorizing downloads, follow-ups, retries and Undo. Only the stored failed initial revision may retry without payment. Check paid child access at claim, before metering and at publication. The session response reports paid status for the UI. It grants no authority to future requests. Return private no-store responses and 404 for inaccessible files.

## D32 — Hosted checkout attempts, 2026-12-25

Keep the server quote on the order. Migration 009 stores a separate random attempt ID, provider session ID, HTTPS return origin and fixed expiry. One attempt per order may remain current. Derive the bookmark from the initial revision so deleting the session also removes the job reference locally. Only the opaque order, attempt and bookmark IDs accompany purchase data. Never persist the hosted URL. Ignore forwarded hosts. Both return paths use the same bookmark and grant no access.

Serialize attempt selection on the live owner and order. Release database locks before network calls. Concurrent requests share a provider call when possible and use the same [Stripe idempotency key](https://docs.stripe.com/api/idempotent_requests) across processes. Bind the returned ID before retrieving current state because creation responses can be cached. Recheck ownership, lifetime, order state and ID before returning an open URL. Replace an attempt only after Stripe reports it expired and unpaid. A completed session, including one pending settlement, blocks another checkout. Unknown outcomes stay locked. P26 must reconcile them.

Cap checkout lifetime at one hour and the manuscript deadline. Require more than 31 minutes remaining for a new attempt to accommodate [Stripe's 30-minute minimum](https://docs.stripe.com/api/checkout/sessions/create) and request latency. For a missing provider ID, stop POST retries 22 hours after the fixed expiry, at most 23 hours after reservation. This leaves a margin before Stripe may prune the key. An unresolved attempt then needs reconciliation. Keep the sandbox account stable and preserve request parameters across retries.

Use the versioned Stripe REST adapter with adaptive pricing disabled. Filter eligible methods dynamically by currency. Only standard Stripe-hosted URLs and test keys are supported. P30 must verify sandbox availability and payment methods on real devices before any production rollout.

## D33 — Payment reconciliation, 2026-12-25

Use the untouched JSON bytes for [Stripe signature verification](https://docs.stripe.com/webhooks/signature). Treat an authenticated event as a lookup hint. Retrieve the Checkout Session with its expanded PaymentIntent and latest charge. Match the durable order and attempt even after deletion removes the bookmark. A verified event can bind an ID lost after a POST. Use the same lookup on an authenticated bookmark check to recover missed confirmation. Never accept payment state from the browser.

Migration 010 records the event ID, attempt outcome and access decision in one transaction. Fetch Stripe data before locking the session, order and attempt. A full refund is terminal even when an older lookup finishes later. A failed completed payment retires its attempt. A pending payment blocks a new checkout. A cancelled open checkout can be resumed at the same hosted URL.

## D34 — Refunds and support, 2026-12-25

The first verified payment owns the entitlement. Record a second successful payment on its own attempt and expose it for manual review. A full refund of the winning payment locks the session permanently, fails outstanding child work and invalidates leases in the same transaction. Partial refunds preserve access. A refund discovered before success cannot be undone by stale success. A refund on a superseded attempt cannot cancel the replacement checkout.

Keep support separate from the public API. The operator command uses the same provider validation and transaction as a webhook. The payment_review view derives unresolved duplicate and late charges from payment references alone. A full refund clears its own review entry. Use manual provider refunds so retries cannot initiate transfers. Do not retain or restore a student document for support.
