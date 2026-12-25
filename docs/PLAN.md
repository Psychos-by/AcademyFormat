# Format My Work implementation tracker

Read [agent instructions](../AGENTS.md), [scope](MVP.md), [contracts and decisions](ARCHITECTURE.md) and [test cases](ACCEPTANCE.md). This file is the authoritative progress record. Update it in the same change as implementation work.

## Current handoff

Updated 2026-12-25. **P26, P28 and P29 complete. Start P20 next.** Build a clean Docker Compose setup, isolate the native renderer and rasterizer, then verify Linux fonts and rendering with synthetic documents and failure fixture E. No deployment started. Stop old workers before applying migration 008. Legacy revisions without derivatives cannot serve previews.

Migration 010 adds reconciliation and support records. Existing Stripe test setups now need the webhook signing secret. See README for the sandbox support command. Sales remain disabled. P30 still needs actual HTTPS webhook recovery, account and payment method checks, device evidence and approved terms. P22 remains unverified.

## Open tasks

### Implementation order

Work from top to bottom. IDs stay fixed when priorities change. P20 can start at any time before P30.

| Step | ID | Task | Status | Depends on | Remaining work |
|---|---|---|---|---|---|
| 1 | P20 | Prepare VPS deployment | TODO | P13h | Verify Docker Compose and Linux rendering from a clean setup. |
| 2 | P30 | Verify Stripe deployment | TODO | P20, P28, P29 | Exercise sandbox checkout over HTTPS and record production readiness. |
| 3 | P22 | Verify the release candidate | TODO | P16, P17, P18, P19, P20, P30 | Run T01–T16 and record evidence for the candidate. |

### Completion criteria

- **P24 · Access (T10, T14, T15).** Prove new and migrated sessions default to locked, order retries are idempotent and a verified purchase unlocks exactly one live session. Keep all ten requests available at unlock.
- **P27 · Delivery (T03, T08–T11, T14).** Implement D29. Replace canvas stamping and the shared PDF route. Migrate browser and API tests to separate preview and clean downloads. Prove locked operations cannot queue work or leak clean files.
- **P25–P26 · Stripe (T15).** P25 must create one server-priced checkout per active attempt with eligible local methods. P26 must verify signatures, reconcile delayed events and recover a paid session after interruption. Test each adapter path offline.
- **P28–P29 · Student and support flows (T09, T14–T16).** P28 must show price, expiry, locked controls and recoverable status. P29 must prove full refunds revoke access and document resolution of duplicate or late charges without restoring deleted content.
- **P20 · Deployment (T01–T11, T13).** Document startup, limits, isolation, expiry, provider disclosure and error handling. Verify Linux fonts and rendering, build failure fixture E and link automated clean-run evidence.
- **P30 · Launch checks (T15–T16).** Record sandbox evidence for each required method, HTTPS and webhook recovery. Document configuration, key separation, rollback and support in README. Verify account activation, approved prices, payout setup, customer terms and refund disclosures before sales. No live charge required.
- **P22 · Release (T01–T16).** Check the release build with synthetic live OpenAI requests, desktop Word and Zotero. Compare previews and downloads, record limitations and complete the release record. Do not release with unverified required cases.

### Blocked work outside the release sequence

| ID | Task | Status | Depends on | Blocker |
|---|---|---|---|---|
| P21 | Audit APA 7 and Polish APA 7 formatting rules | BLOCKED | P13k | The full APA Publication Manual (7th edition) is unavailable. |

Both presets already exist. P21 checks what they cover and where students still need to make manual changes. P22 can proceed without this audit. Full APA compliance remains unverified.

- **P21 · Standards (F09, T06).** Obtain the full manual and compare both current APA profiles and their guidance clause by clause. Check gaps identified in the earlier v2 review against the current catalog (v5 at handoff). Implement missing supported rules and document exceptions. The public checklist alone cannot establish full compliance.

### Tracking rules

Use the next unused number (currently P31) for each new task. Keep IDs stable when priorities change. Give separately verifiable work its own row. Keep open tasks in implementation order and list blocked work separately. Keep one ACTIVE row per agent. A TODO row is ready when its dependencies are DONE. Record the exact obstacle for BLOCKED work. Move a row to completed work only when its exit criteria have evidence. Update the handoff and append a dated log entry each session.

Older references map to the current IDs as follows. P13aa → P16, P13m → P17, P13v → P18, P13j → P19, P14 → P20, P13l → P21 and P15 → P22. Earlier completed tasks retain their original IDs. The session log records status at the time of each entry.

## Release record

Record outcomes per case as PASS, FAIL, BLOCKED or NOT RUN. Link the candidate revision, commands and evidence. Split grouped rows when results differ.

| Checks | Outcome | Evidence |
|---|---|---|
| T01, T02 — preservation and layout | NOT RUN | — |
| T03, T04 — mandatory tables | NOT RUN | — |
| T05 — academic objects and pagination | NOT RUN | — |
| T06, T07 — guides, presets and AI | NOT RUN | — |
| T08, T09 — delivery safety and browser journey | NOT RUN | — |
| T10, T11 — isolation, expiry and recovery | NOT RUN | — |
| T12 — Word and Zotero | NOT RUN | — |
| T13 — usage and spending limits | NOT RUN | — |
| T14 — server previews and locked access | NOT RUN | — |
| T15 — checkout and unlock | NOT RUN | — |
| T16 — payment lifecycle and deployment | NOT RUN | — |

## Completed work

| ID | Status | Depends on | Deliverable and exit criteria | Evidence |
|---|---|---|---|---|
| P29 | DONE | P26, P27 | Revoke paid access on full refund and resolve duplicate and late charges without restoring files. | D34, README support procedure and 2026-12-25 PostgreSQL and CLI tests |
| P28 | DONE | P26, P27 | Show price and terms, resume incomplete checkout and recover status on desktop and mobile. | 2026-12-25 desktop and mobile Chromium tests |
| P26 | DONE | P25 | Verify signed notifications, fetch current status and reconcile interrupted payments once. | D33 and 2026-12-25 settlement tests |
| P25 | DONE | P24 | Create server-priced Stripe Checkout Sessions with dynamic eligible methods and durable retries. | D32, migration 009 and 2026-12-25 offline Stripe and PostgreSQL checks |
| P27 | DONE | P23, P24 | Serve marked previews, separate paid downloads and gate edits through publication. | D31, migration 008 and 2026-12-25 P27 verification |
| P24 | DONE | P23 | Persist orders, validate server prices, default to locked and grant ten edits once per verified purchase. | D30, migration 007 and 2026-12-25 PostgreSQL tests |
| P23 | DONE | P19 | Defined zero locked edits, paid access and protected delivery. | MVP, D29, T14–T16 and 2026-12-25 planning log |
| P01 | DONE | — | Bootstrap pnpm TypeScript workspace, minimal core and DOCX modules, offline Vitest, type checks, local artifact and secret ignores. Pin tool versions and document verified setup/test commands. | packages/, tests/workspace.test.ts, README.md, 2026-12-17 log |
| P02 | DONE | P01 | Build synthetic A–C fixtures. Compare library and selective OOXML edits on no-op, paragraph font and visible grid-to-minimal changes. Record automated T01, T03, T04 subset and D01 decision with reproducible commands. Track desktop verification separately in P22. | [Comparison](evidence/P02.md), D01 |
| P03 | DONE | P02 | Define shared schemas for stable IDs, roles, source locations, rules, conflicts, capability flags, operations and revision states. Test invalid targets, absent/false/zero and deterministic planning in T02, T07. | packages/core/src, tests/contracts.test.ts, D02, 2026-12-17 log |
| P04 | DONE | P03 | Build production DOCX inspector, private anchors, copy-on-write adapter and integrity validator. Verify automated T01 and corruption cases from T08 before expanding formatting. | packages/docx/src, tests/manuscript.test.ts, D05 |
| P05 | DONE | P04 | Implement F05 first. Exercise all basic table modes, cell-level overrides, header repeat and preservation on B/C. Pass T03 and T04 XML checks. Preview checks follow in P10. | [Table evidence](evidence/P05.md), D06 |
| P06 | DONE | P05 | Implement F01–F04 layout, typography, paragraphs, native styles and protected sections using supplied role maps. Pass T02 and rerun T03–T04. | [Layout evidence](evidence/P06.md), D09 |
| P07 | DONE | P06 | Implement F06–F08 captions, footnotes, bibliography, simple page numbering and existing TOC handling. Pass automated T05. | tests/academic.test.ts, tests/pagination.test.ts, D10 |
| P08 | DONE | P03 | Implement DOCX, text-PDF and TXT guide extractors, provenance, preset subsets F09 and rule resolution. Build D. Verify T06 including conflicts and unsupported formats. | [Preset evidence](evidence/P08.md), tests/extract.test.ts |
| P09 | DONE | P08 | Implement OpenAI and fake adapters, independent role and requirement analysis, chunk reconciliation, corrections and caching. Pass offline T07 and verify AI reuse rules from T09. | tests/analysis.test.ts, tests/openai.test.ts, D07 |
| P10 | DONE | P05 | Add isolated LibreOffice renderer and internal PDF artifacts. Render candidate copies, check fonts and visual T03–T04, test T08 failure paths. Document reproducible renderer setup. | [Preview evidence](evidence/P10.md), D08 |
| P11 | DONE | P03 | Add PostgreSQL, migrations, session-scoped artifact storage, revision records, leased worker queue and cleanup. Exercise T11 and storage portion of T10. | tests/persistence.integration.ts, 2026-12-17 log |
| P12 | DONE | P07, P09, P10, P11 | Integrate API, worker, immutable revisions, review/resume and authorized downloads. Test T08–T11 via API, including retries, invalidation and deletion races. | [API evidence](evidence/P12.md), D11 |
| P13 | DONE | P12 | Deliver P13a and P13b. Pass revised T06, T07, T09 and T11 locally. | [Local acceptance](evidence/P13.md), D13 |
| P13a | DONE | P12 | Implement AI conflict resolution, scoped precedence, active result, confirmed Undo and persistent cumulative change count. Test API and recovery. | [API and recovery](evidence/P13a.md), D12 |
| P13b | DONE | P13a | Build React upload, progress, read-only summary, original/formatted preview, text requests, count, Undo confirmation and download. Verify T09 in browser. | [Local acceptance](evidence/P13.md), D13 |
| P13c | DONE | P13 | Prepare the public name and browser identity for formatmywork.com. Check the client build and browser journey. | apps/web, tests/browser.integration.ts, 2026-12-18 branding log |
| P13d | DONE | P13 | Bookmark jobs, display manuscript name, suffix exports and cover processing with a loader. Rerun T09. | D15, tests/browser.integration.ts, 2026-12-18 log |
| P13e | DONE | P13d | Meter AI calls, enforce configurable budgets and verify private daily and job dashboards with revision and step detail. | D16, tests/{usage,browser}.integration.ts, 2026-12-18 log |
| P13f | DONE | P13e | Price GPT-6 Luna including cache writes and verify budget reservations and totals. | D16, tests/{pricing.test,usage.integration}.ts, 2026-12-18 Luna log |
| P13g | DONE | P13f | Diagnose OpenAI failures, expose safe causes and verify retry guidance. | 2026-12-18 log |
| R01 | DONE | P13g | Compare the processed Formatigo page with local results and identify release investigations and additions. | [Research](FORMATIGO.md), 2026-12-18 log |
| P13h | DONE | P13g | Ten corrections, 14-day deadline, preview watermarks and PDF delivery. | D17, 2026-12-18 P13h log |
| P13i | DONE | P13h | Resolve standalone apa7 instructions and add missing TOC generation to release scope. | D18, 2026-12-18 log |
| P13k | DONE | P13i | Optional APA standard selection, expanded versioned rules and manual checks, guide and correction precedence. | D19, 2026-12-18 log |
| P13u | DONE | P13q | Redesign the preview and revision page to show verified formatting totals, a breakdown, before/after examples and remaining checks. Keep comparison, adjustments, Undo and downloads accessible. Verify counts across revisions on desktop and mobile. | [R01 research](FORMATIGO.md), T09 workflow cases. D25, tests/comparison.test.ts, 2026-12-21 verification. |
| P13w | DONE | P13u | Single-column results, thumbnail gallery, all verified improvements and rule outcomes, streamlined downloads without APA reference panels. | D26, T09, tests/browser.integration.ts and tests/comparison.test.ts, 2026-12-21 |
| P13x | DONE | P13w | Collapse improvement categories, separate manual review from missing comparison data, prioritize check results and restore form spacing. | T09, D26 addendum and 2026-12-21 log |
| P13y | DONE | P13x | Plain-language check outcomes and green Fixed markers on corrected rows at both widths. | T09 browser assertions, 2026-12-21 log |
| P13z | DONE | P13y | Group informational outcomes, number exported revisions, strengthen preview-only domain watermark. | T09 and P13z architecture note, 2026-12-21 log |
| P13ab | DONE | P13z | Allow section page setup through title protection from standards, guides and notes while preserving title content. | `61638fb`, 2026-12-22 log, tests/layout.test.ts, API and preview integration |
| P13q | DONE | P13p | Separate section context from block roles, reconcile heading depth and apply grouped formatting with scoped exceptions. | D24, tests/consistency.test.ts, 2026-12-20 log |
| P13p | DONE | P13o | Correct standalone section labels and remove redundant subsection page breaks with preservation checks. | D23, tests/consistency.test.ts, 2026-12-20 replay |
| P13o | DONE | P13n | Centralize configurable standards and prove independent formatting using a non-APA profile. | D22, tests/consistency.test.ts, 2026-12-20 log |
| P13n | DONE | P13k | Normalize APA prose and native headings, infer simple headers and verify borders, scope post-heading corrections, validate manual indentation and report residual layout issues. Test synthetic DOCX and rendered output. | D21, tests/consistency.test.ts, 2026-12-20 replay |
| R02 | DONE | P13k | Review generated Polish paper and actual APA 7 result for formatting and structural gaps. | [Audit](APA7-RESULT-AUDIT.md), 2026-12-18 log |
| P16 | DONE | P13z | Verify informal notes, guide attribution, inferred style switches and withdrawals against live proposals and downloaded DOCX. | tests/instructions.live.test.ts, tests/analysis.test.ts, 2026-12-22 P16 log |
| P18 | DONE | P13q | Separate leading title pages, preserve layout and check revisions in DOCX, PDF, Chromium and LibreOffice Writer. | `0ff37fe`, D27, tests/title-writer.integration.ts and 2026-12-22 logs. Desktop Word remains in P22. |
| P19 | DONE | P13i | Generate one requested editable TOC, preserve existing contents, check PDF destinations and refresh after editing in Writer. | `b6b2b1e`, D28, tests/toc-writer.integration.ts and 2026-12-24 and 2026-12-25 logs. Desktop Word remains in P22. |
| P17 | DONE | P13k | Verify live structure across chunks, native heading depth, chapter and prose targeting, post-heading indentation, uncertain content and follow-up reuse. | tests/structure.live.test.ts, tests/{openai,summary}.test.ts, 2026-12-22 P17 live and offline logs |

### Completed title page and contents criteria

- **P18 · Title page (F04, T02, T09, T12).** Reproduce the 2026-12-20 failure with a short unstyled title followed by an introduction. Preserve title content and typography, allow page setup and display the reminder. Check missing, existing and ambiguous boundaries in DOCX, PDF and the browser. Avoid duplicate breaks. Required before release.
- **P19 · Contents (T05, T12).** Use heading levels 1–3 for an explicit note or guide request. Preserve existing and manual contents, warn on ambiguity and prevent duplicates. Validate the field, verify PDF page numbers and refresh in LibreOffice Writer locally. Repeat in desktop Word for P22.

## Session log

Append a short entry for every working session. Keep the latest actionable state at the top in Current handoff.

### 2026-12-16 — Planning

- Created README.md, AGENTS.md and docs/{MVP,ARCHITECTURE,ACCEPTANCE,PLAN}.md in the empty repository.
- Recorded the MVP, including basic table formatting as a release gate. Selected no DOCX engine yet.
- Documentation consistency checks only. All implementation and acceptance checks remain outstanding. Next action is P01.

### 2026-12-16 — P01 environment check

- Changed docs/PLAN.md only. `git --version` 2.54.0, `node --version` 25.9.0, `pnpm --version` 10.33.1. `git status --short` and Git diffs unavailable outside a repository. Reviewed against a saved copy with `diff -u`.
- In a temporary package with one typed string assertion, ran `pnpm add -D --ignore-scripts typescript@7.0.2 vitest@5.1.2 --reporter=append-only` with network access, then `pnpm exec tsc --noEmit --strict --skipLibCheck --module nodenext --target es2022 smoke.test.ts` and `pnpm exec vitest run`. Type check passed and 1/1 test passed, including an offline rerun. Versions are unpinned in the project.
- Outside the sandbox, `pg_isready -h localhost -p 5432` accepted connections (psql 18.4). Codex LibreOfficeDev 26.8 alpha created a nonempty PDF with `soffice -env:UserInstallation=file://$PWD/profile --headless --convert-to pdf sample.txt` despite font cache errors. P10 still needs isolated DOCX rendering and font checks.
- Docker and Compose absent from PATH. Word and Zotero not found in Applications or Spotlight. OPENAI_API_KEY unset in this shell. These affect later tasks. Skipped T01–T12 because no application or fixtures exist. Next establish Git tracking and scaffold P01.

### 2026-12-17 — P01 complete

- Initialized Git, fetched origin and tracked main (only .gitignore upstream). Preserved local docs. Added root workspace config, lockfile, tool pins, packages/{core,docx}, tests/workspace.test.ts, README setup and local ignores.
- Cold offline install lacked the TypeScript tarball. Ran `pnpm install --ignore-scripts && pnpm check` successfully (1 test), `git check-ignore .env.local artifacts/raw.json private/notes.txt secrets/api.key sample.docx sample.pdf` matched all six and `git diff --check` passed. Next P02.

### 2026-12-17 — P02 complete

- Added tests/fixtures/docx.ts, comparison, selective and Office Kit probes/tests, package pins and Node types. Recorded D01 in ARCHITECTURE.md. See [commands and results](evidence/P02.md). An offline reinstall encountered a pnpm store mismatch. Normal install and frozen install passed using the same store.
- T01/T03/T04 subsets only. Desktop and isolated renderer checks deferred. Next P03.

### 2026-12-17 — P03 complete

- Added packages/core/src/{contracts,plan}.ts, exports, Zod 4.6.7 pin, lockfile, tests/contracts.test.ts, README probe command and ARCHITECTURE.md D02. Added a test for the documented operation. Corrected the parameterized test types after the first type check rejected the heterogeneous cases.
- Ran `pnpm install --frozen-lockfile --ignore-scripts` and `pnpm check`. Repeated in a fresh copy without node_modules using `pnpm install --offline --frozen-lockfile --ignore-scripts && pnpm check`. All 44 packages reused, strict type check and 42/42 tests passed on both runs. Reviewed `git diff --check` and `git status --short --untracked-files=all`. No generated documents in the change set.
- T02 and T07 contract subsets only. Full T01–T12 await application and release candidate. No production upload support yet. Next build the bounded P04 inspector on A–C.

### 2026-12-17 — Baseline committed, P08 and P11 complete

- Rechecked P01–P03 with `pnpm check` (42 tests), reviewed staged changes with `git diff --cached --check` and committed 50a19b2 locally.
- Added packages/instructions, tests/fixtures/guides.ts, tests/{extract,presets}.test.ts and docs/evidence/P08.md. `pnpm exec vitest run tests/presets.test.ts tests/extract.test.ts` passed 12/12 for T06 extraction and resolution, including scanned and partial PDFs, per-file failures, source locations and conflict review. No browser or live AI yet.
- Added packages/persistence with migration and store. `node --test tests/persistence.integration.ts` passed 8/8 on isolated PostgreSQL 18.4 including empty migration, lease expiry, one publication, database restart, cross-session denial, revocation, expired sessions and interrupted cleanup. T10/T11 storage scope only. P12 must run cleanup and connect validation to publishing. Next finish P04 corruption tests.

### 2026-12-17 — P04 complete and combined verification

- Added packages/docx/src/{package,inspect}.ts, exports, workspace manifests, pnpm-lock.yaml, README setup, architecture D03–D05 and tests/manuscript.test.ts. Verified A–C byte-identical no-op copies, stable IDs, private anchors, nested and title protection, an existing table header toggle and independent rejection of paragraph, field, image, cell, relationship, media and footer changes. T01/T08 automated scope only. T10 also covers malformed and oversized inputs.
- Ran `pnpm check` locally. In a clean temporary copy without node_modules ran `pnpm install --offline --frozen-lockfile --ignore-scripts && pnpm check && node --test tests/persistence.integration.ts`. All 72 dependencies reused, strict type check passed, 66/66 Vitest and 8/8 integration checks passed. Reviewed `git diff --check` and `git status --short --untracked-files=all`.
- Full release cases remain NOT RUN. No API, browser, renderer isolation, live provider or desktop verification in this increment. Next implement P05 on fixture B and test preservation on C.

### 2026-12-17 — P04/P08/P11 commit and P05/P09 complete

- Rechecked the previous increment with `pnpm check` (66 passed), `node --test tests/persistence.integration.ts` (8 passed) and `git diff --cached --check`. Committed 6e38702 locally.
- P05 added packages/docx/src/{table,cell}.ts and updated inspect.ts, exports, core contracts/planner and instructions resolution. Added tests/{cell,table}.test.ts and tests/table-example.ts. `pnpm exec vitest run tests/table.test.ts tests/cell.test.ts tests/manuscript.test.ts` passed 24/24. [T03/T04 XML and render evidence](evidence/P05.md). P10 isolated preview and P07 caption formatting remain separate.
- P09 added packages/intelligence, tests/{analysis,openai}.test.ts and workspace links. `pnpm exec vitest run tests/analysis.test.ts tests/openai.test.ts` passed 29/29, covering offline T07 and T09 reuse. HTTP mocked. No live credentials or browser run. Session cache lifecycle needs P12 integration.
- Updated README, ARCHITECTURE D06/D07 and lockfile. In a clean temporary copy ran `pnpm install --offline --frozen-lockfile --ignore-scripts && pnpm check && node tests/table-example.ts && node --test tests/persistence.integration.ts`. Strict type check, 107/107 tests and 8/8 database checks passed. Example produced two planned operations. Reviewed `git status --short --untracked-files=all` and `git diff --check`. Next start P06 with fixture A.

### 2026-12-17 — P10 installed-app verification

- Changed docs/PLAN.md only. Verified `/Applications/LibreOffice.app/Contents/MacOS/soffice --version` (26.8.3.1). On disposable copies of the synthetic table example, ran `/Applications/LibreOffice.app/Contents/MacOS/soffice -env:UserInstallation=file://$PWD/profile --headless --convert-to pdf original.docx formatted.docx`. The Codex sandbox produced no output. Outside it, both exported successfully. Both DOCX copies matched the originals with cmp.
- Inspected `pdftoppm -r 95 -f 1 -singlefile -png -H 315 formatted.pdf formatted` and the equivalent original. Three rules and alignment visible. Repeated with a fresh profile and minimal environment, identical crops. Fontconfig warnings persisted. PDF BaseFont names include Liberation Sans and Carlito, no Arial despite explicit DOCX settings and a local Arial.ttf.
- No code changes, full suite skipped. Next implement P10 process isolation, timeouts, PDF checks and font reporting. No release status change.

### 2026-12-17 — P10 complete

- Verified the previous work with `pnpm check` (107 tests), ran `git diff --cached --check` and committed P05/P09 as 93842bf locally.
- Added packages/preview, DOCX explicit font inspection, workspace links, tests/preview.test.ts and tests/preview.integration.ts. Reused the synthetic generator in tests/table-example.ts. Updated README, ARCHITECTURE D08 and [P10 evidence](evidence/P10.md). Early sandbox launches failed until LibreOffice had a job-local working directory, explicit data read permission and scoped local IPC.
- In a clean copy ran `pnpm install --offline --frozen-lockfile --ignore-scripts && pnpm check && pnpm test:preview && node --test tests/persistence.integration.ts`. Strict type check, 118/118 Vitest, 4/4 real renderer and 8/8 database checks passed. Reviewed Git changes and the page images. Only synthetic material used. No live OpenAI, browser, container, Word or Zotero checks, which belong to later tasks.
- macOS renderer only. Arial substitution detected and synthetic chart area blank. The T03/T04 preview and T08 failure subsets do not establish release acceptance. Next implement P06 on fixture A.

### 2026-12-17 — P06 complete

- Extended packages/core, packages/docx, packages/instructions and packages/intelligence for section-aware rules, layout, native headings, typography, paragraph settings, protection and validation. Updated tests/{analysis.test,preview.integration,layout.test,paragraph.test,section.test}.ts and tests/fixtures/layout.ts, README, ARCHITECTURE D09–D10 and [P06 evidence](evidence/P06.md).
- Corrected the XML test for omitted attributes (DOM returns null). Ran `pnpm check` (strict type check and 136/136), `pnpm test:preview` (5/5), `node --test tests/persistence.integration.ts` (8/8), `git diff --check` and reviewed status and changes. The first page rendered identically before and after the chapter break. See evidence for comparison commands.
- T02 and table regressions verified on synthetic fixtures. No release candidate, live provider, Word, Zotero or VPS testing. Next implement P07 and test T05, including retained TOC fields and explicit refresh guidance.

### Entry template

- Date, task IDs and status changes
- Changed paths and decision IDs
- Verification commands, results, evidence paths and skipped checks
- Blockers, remaining work and precise next action

### 2026-12-17 — P07 academic objects

- Updated packages/{core,docx,instructions,intelligence}, tests/{academic,pagination}.test.ts and D10. `pnpm typecheck` and `pnpm exec vitest run tests/{academic,pagination,layout,analysis,openai,contracts,manuscript,paragraph,presets,table,cell,section}.test.ts` passed 113/113. Automated T05 checked XML and preservation on synthetic A–C. Word and Zotero remain manual T12 work. Next integrate the P12 worker.

### 2026-12-17 — P12 native API and worker

- Added packages/server, packages/persistence/migrations/002.sql and tests/api.integration.ts. Updated persistence and its integration suite, package.json, pnpm-lock.yaml, README, architecture D11 and [P12 evidence](evidence/P12.md).
- Clean temporary copy passed `pnpm install --offline --frozen-lockfile --ignore-scripts`, `pnpm check` (145/145), `pnpm test:api` (1/1), `pnpm test:preview` (5/5), and `node --test tests/persistence.integration.ts` (9/9). Native HTTP tested T08, API portions of T09, T10 and T11 with synthetic data. Arial substitution remains. Browser work awaits P13, deployment P14 and live provider and desktop interoperability P15.
- Next build the React upload and progress view, then verify the complete T09 browser journey.

### 2026-12-17 — P13 workflow revision

- Updated docs/{MVP,ARCHITECTURE,ACCEPTANCE,PLAN}.md for automatic resolution, natural-language changes and confirmed Undo. T06, T07, T09 and T11 reopened. Documentation only. Checked document consistency and whitespace with `git diff --check`. Runtime checks deferred because P12 still uses manual review and history. Next implement P13a with offline conflict and precedence tests.

### 2026-12-17 — P13a analysis

- Added bounded candidate resolution and table scope merging in packages/{intelligence,instructions} and offline tests. `pnpm exec vitest run tests/analysis.test.ts` initially failed both new cases. After implementation `pnpm typecheck` and `pnpm exec vitest run tests/analysis.test.ts tests/openai.test.ts` passed (32 tests). Next persist current result and count.

### 2026-12-17 — P13a persistence

- Added migration 003 and session-locked publication, deduplication and Undo in packages/persistence. Updated tests/persistence.integration.ts. Sandbox denied PostgreSQL shared memory. Native `node --test tests/persistence.integration.ts` passed 9/9 after fixing the expected migration count. Next verify HTTP transitions with the worker.

### 2026-12-17 — P13a HTTP

- Updated packages/server and tests/{api.integration,fixtures/docx}.ts for the combined A+B journey. `pnpm check` passed (147 tests) and native `pnpm test:api` passed (1 scenario). Next verify partial compound updates and unsupported follow-ups before closing P13a.

### 2026-12-17 — P13a complete

- Updated packages/{core,instructions,intelligence,persistence,server}, migration 003, tests/{analysis.test,openai.test,api.integration,persistence.integration,fixtures/docx}.ts, README and docs/{ARCHITECTURE,PLAN,evidence/P13a}.md. Added scoped compound updates, preset extraction, current-only access, confirmed Undo and atomic cumulative usage.
- Final `pnpm check` passed (150/150), native `pnpm test:api` passed (1/1), native `node --test tests/persistence.integration.ts` passed (9/9). Reviewed diff and ran `git diff --check`. See [P13a evidence](evidence/P13a.md) for scenario results. No populated P12 upgrade tested. Migration cancels unfinished legacy jobs. Standalone preview suite skipped because renderer unchanged and native HTTP exercised conversion. Browser, VPS, live OpenAI and desktop checks remain with P13b–P15.
- Next implement P13b upload and progress, then run T09 in the browser with synthetic AB.

### 2026-12-18 — P13b browser milestone

- Added apps/web React client, browser integration, shared fixtures and demo launcher. Updated package.json, pnpm-lock.yaml, tsconfig.json and tests/api.integration.ts. Fixed a Vite proxy collision with the client module. Native `pnpm test:browser` passed twice after the fix. Reviewed desktop and mobile images in ignored artifacts/browser.
- Verified `pnpm demo` with generated A+B and both guides using Chromium. The first launcher left a temporary cluster on Ctrl+C. Removed it, switched to a managed HTTP listener on 5178, repeated the browser smoke check and confirmed Ctrl+C exited cleanly and removed the cluster. Next finalize documentation and repeat local checks.

### 2026-12-18 — P13b and P13 complete locally

- Finalized apps/web, tests/{browser.integration,api.integration,demo,fixtures/local,fixtures/postgres,fixtures/provider}.ts, package.json, pnpm-lock.yaml, tsconfig.json, README.md, docs/{PLAN,ARCHITECTURE,evidence/P13}.md and D13. Kept the scripted provider outside the production server. The upload and result screenshots and generated inputs are ignored.
- Ran `pnpm install --offline --frozen-lockfile --ignore-scripts && pnpm check && pnpm build:web && pnpm test:browser && pnpm test:api && node --test tests/persistence.integration.ts && pnpm test:preview`. Passed 150 unit, 1 Chromium, 1 HTTP, 9 persistence and 5 renderer checks. Reviewed the diff and ran `git diff --cached --check`. See [P13 evidence](evidence/P13.md) for local T06/T07/T09/T11 and warnings.
- No deployment, live AI or desktop interoperability runs. These remain P14–P15 work. Next verify network and filesystem isolation for a Linux rendering job in P14.

### 2026-12-18 — P13c branding complete

- Applied Format My Work and the planned canonical origin https://formatmywork.com/ in apps/web/{index.html,main.tsx,Upload.tsx,style.css,public/mark.svg}. Updated README.md, docs/{MVP,PLAN}.md, server startup messages and tests/browser.integration.ts. Kept internal identifiers unchanged.
- `pnpm check` passed strict typing and 150 tests. `pnpm build:web` passed with the existing icon library directive warnings. Native `pnpm test:browser` passed T09 including page title, canonical URL, name and icon. Reviewed the mobile screenshot and `git diff --check`. Skipped standalone API, renderer and persistence reruns because only branding and log text changed.
- No DNS or hosting changes. P14 should verify deployment isolation and prepare HTTPS for formatmywork.com.

### 2026-12-18 — Public addresses approved

- Recorded the approved domain, API path, www redirect and support address in docs/ARCHITECTURE.md D14 and updated the P14 handoff in docs/PLAN.md. Reviewed the diff and ran `git diff --check`. Documentation only, so runtime tests were skipped.
- DNS, HTTPS, routing and mail delivery remain unconfigured by this work. Next start P14 with the Linux renderer isolation check.

### 2026-12-18 — P13d browser bookmarks and processing feedback

- Updated apps/web/{client.ts,main.tsx,Upload.tsx,style.css}, packages/{server/src/api.ts,persistence/src/index.ts}, tests/{api,browser}.integration.ts, README.md and docs/{MVP,ACCEPTANCE,ARCHITECTURE,PLAN}.md. Preserved the testing summary. No migration needed.
- `pnpm check` passed strict typing and 150 tests. `pnpm build:web` passed with existing directive warnings. The sandbox denied PostgreSQL shared memory, then native `pnpm test:api` passed. Fixed the Playwright test to use an explicit browser context for multiple tabs. Native `pnpm test:browser` passed T09 with the real local renderer, Unicode downloads, full viewport loader, stable URL, same-profile recovery, cross-profile rejection and deletion. Reviewed the diff and ran `git diff --check`. Skipped standalone renderer and persistence suites because rendering and schema were unchanged. Live AI, Word and Zotero remain release checks.
- Bookmarks require the original browser cookie and a live session. Stopping the temporary demo invalidates them. Next start P14 with Linux renderer isolation and verify HTTPS forwarding for Secure cookies during proxy setup.

### 2026-12-18 — P13e metering milestone

- Added migration 004, usage storage, worker steps, pricing and Responses metering in packages/{persistence,server,intelligence}. Updated migration count in tests/persistence.integration.ts. `pnpm typecheck` passed. Sandbox blocked PostgreSQL shared memory, then native `pnpm test:api` passed 1/1 with the offline worker. Next verify actual ledger values, budgets and dashboard access with synthetic responses.

### 2026-12-18 — P13e usage and job lookup complete locally

- Updated apps/web/{main.tsx,Usage.tsx,usage.css}, packages/intelligence/src/{analysis,openai}.ts, packages/persistence/{migrations/004.sql,src/index.ts,src/usage.ts}, packages/server/src/{api,start,worker,meter,pricing}.ts, tests/{demo,fixtures/local,openai.test,pricing.test,browser.integration,persistence.integration,usage.integration}.ts, README and docs/{PLAN,MVP,ARCHITECTURE,ACCEPTANCE}.md. Preserved P13d edits. Local T13 PASS with synthetic Responses, discounted input, failed attempts, cache reuse, limits, authorization, deletion and browser lookup. No release candidate.
- `pnpm check` passed strict typing and 152 tests. `pnpm build:web` passed with existing directive warnings. Native `pnpm test:browser` passed. Native `node --test tests/usage.integration.ts tests/persistence.integration.ts` passed 10/10. Native `node --test tests/usage.integration.ts tests/persistence.integration.ts tests/api.integration.ts tests/browser.integration.ts` passed 11/12 with a fetch EPIPE in the API suite. Native `node --test --test-concurrency=1 tests/api.integration.ts tests/browser.integration.ts tests/persistence.integration.ts tests/usage.integration.ts` passed 12/12. After adding child lookup and unknown-price cases, `pnpm typecheck` and native `node --test tests/usage.integration.ts` passed. Reviewed diffs and ran `git diff --check`. Skipped standalone preview tests because rendering was unchanged and exercised by integration tests. No live OpenAI charges, VPS, Word or Zotero checks.
- Usage is estimated. Missing metadata holds reservations. The parallel HTTP failure did not reproduce serially. Next start P14 with Linux renderer isolation, then configure private operator access and verify pricing against live synthetic calls before release.

### 2026-12-18 — P13f Luna pricing

- Added standard gpt-6-luna rates and separate cache write accounting to packages/{server/src/{pricing,meter},intelligence/src/{analysis,openai},persistence/src/{index,usage}}.ts, packages/persistence/migrations/005.sql and apps/web/Usage.tsx. Updated README, docs/{ACCEPTANCE,ARCHITECTURE,PLAN}.md and tests/{pricing.test,openai.test,usage.integration,persistence.integration}.ts.
- Local T13 PASS. `pnpm check` passed strict typing and 153 tests. `pnpm build:web` passed. Native `node --test --test-concurrency=1 tests/usage.integration.ts tests/persistence.integration.ts tests/browser.integration.ts` passed 11/11 including T09, migration, Luna reservations and mixed cache reads and writes. Reviewed diff and ran `git diff --check`. Skipped standalone API and renderer suites because browser and usage tests exercise both. No live calls or invoice comparison. Estimates assume standard pricing and the default 30-minute cache lifetime. Next start P14 with Linux renderer isolation.

### 2026-12-18 — P13g analysis failures and recovery

- Updated packages/intelligence/src/{analysis,openai}.ts, packages/server/src/{meter,worker}.ts, apps/web/main.tsx, tests/{openai.test,usage.integration,browser.integration}.ts, README and docs/{ARCHITECTURE,PLAN}.md. Preserved P13f edits. Only fixed error descriptions cross the worker boundary. Retry retains the original upload and job.
- Local step metadata showed successful input processing and two failed calls without token counts. Two authorized synthetic gpt-5.4-mini probes with 512 output tokens each returned HTTP 429 with billing-related text. Exact account limit unknown. No user content sent by the probes. Live T07 remains blocked.
- `pnpm check` passed types and 166 tests including specific credit and limit codes. `pnpm build:web` passed with directive warnings. Native `node --test --test-concurrency=1 tests/usage.integration.ts tests/browser.integration.ts tests/api.integration.ts` passed 3/3 and `pnpm test:browser` passed with synthetic billing denial and same-job recovery. Native runs preceded the final error-code mapping covered offline. Reviewed diff and ran `git diff --check`. Skipped standalone renderer, Word and Zotero checks as formatting was unchanged. Next confirm API organization credits or limits and retry after restarting the API. P14 remains independently ready.

### 2026-12-18 — R01 processed results review

- Added docs/FORMATIGO.md and updated docs/PLAN.md. Inspected one Polish Safari result, gallery, enlarged preview, checks and delivery disclosure. Compared with local UI, worker and T09 test source. Recommendations only. No checkout, paid output, deletion or new release claims.
- `pnpm exec vitest run tests/table.test.ts tests/preview.test.ts tests/manuscript.test.ts tests/academic.test.ts` passed 36/36. Verified relative report links with Python pathlib and reviewed the diff with `git diff --check`. Skipped full integration, live AI, Word and Zotero runs for this documentation review. Rules and request counts cannot establish measured corrections.
- Next start the P14 Linux renderer isolation check. P13g live retry still depends on resolving the provider limit.

### 2026-12-18 — P13h corrections and file delivery

- Updated apps/web/{Preview,Upload,main}.tsx, client.ts, style.css, packages/persistence/{migrations/006.sql,src/index.ts}, packages/server/src/api.ts, tests/{api,browser,persistence}.integration.ts, README.md and docs/{MVP,ACCEPTANCE,ARCHITECTURE,FORMATIGO,PLAN}.md. Preserved pending changes. Earlier sessions keep their deadlines. The cap counts successful follow-ups. Both downloads remain clean.
- `pnpm check` passed 166 tests and types. `pnpm build:web` passed with directive warnings. `node --test --test-concurrency=1 tests/persistence.integration.ts tests/api.integration.ts tests/browser.integration.ts` passed storage and browser, API failed with fetch EPIPE. `node --test tests/api.integration.ts` passed on retry including the tenth correction and denial after Undo. Reviewed the synthetic browser result screenshot and diff. `git diff --check` passed.
- Release T09–T11 remain NOT RUN. No deployed migration, old-session upgrade rehearsal, live AI, Word or Zotero checks in this local change. PDF font substitution and stale contents require review. Missing TOC creation remains deferred. Next verify Linux renderer isolation and fonts in P14.

### 2026-12-18 — P13i APA 7 shorthand and TOC scope

- Updated packages/intelligence/src/{analysis,fake}.ts, packages/server/src/start.ts, tests/{analysis.test,browser.integration,fixtures/provider}.ts, README.md and docs/{PLAN,MVP,ACCEPTANCE,ARCHITECTURE,FORMATIGO}.md. Preserved staged work. Standalone apa7 selects the verified heading and table preset. P13j gates P15. TOC insertion is planned only.
- `pnpm check` passed types and 168 offline tests. `node --test --test-concurrency=1 tests/browser.integration.ts tests/api.integration.ts` passed 2/2, including APA 7 provenance and downloaded minimal borders with prior font size retained. Reviewed staged context and working diff. `git diff --check` passed. Live model comparison skipped due to prior billing denial. No desktop Word or Zotero run. Release T05, T07, T09 and T12 remain NOT RUN.
- Next build the missing-TOC fixture for P13j. Verify safe insertion, no duplicates and PDF pagination before release. Offline structure detection is limited to known native heading styles and table candidates.

### 2026-12-18 — P13k base standards and P13l coverage review

- Committed the existing work as ac9fc54 before implementation. Updated apps/web/{Upload,Summary,main}.tsx and {style,summary}.css, packages/instructions/src/{apa,presets}.ts, packages/intelligence/src/{analysis,fake,openai}.ts, packages/persistence/src/index.ts, packages/server/src/{api,worker}.ts, tests/{analysis.test,presets.test,api.integration,browser.integration,fixtures/provider}.ts, README.md and docs/{PLAN,MVP,ACCEPTANCE,ARCHITECTURE}.md. See D19. The two profiles define 100 and 104 target/property defaults respectively and 61 manual checklist entries each. These counts do not measure compliance.
- `pnpm check` passed types and 172 offline tests. `pnpm build:web` passed with directive warnings. `node --test --test-concurrency=1 tests/api.integration.ts tests/browser.integration.ts tests/usage.integration.ts` passed 3/3 including a guide overriding the selected standard and a later correction overriding the guide. `pnpm test:browser` passed again after checklist additions and selector clearing checks. Inspected mobile upload and standard screenshots. Clarified chapter labels after screenshot review. Reviewed diff and ran `git diff --check`. The renderer reported possible Times New Roman substitution. Live AI, Word and Zotero remain unverified. Release T06, T07 and T09 remain NOT RUN.
- P13l remains blocked on a full APA Publication Manual for exhaustive comparison. Public student guidance and the Polish adaptation underpin the current catalog. Next independent task P13j starts with the missing-TOC fixture.

### 2026-12-18 — R02 audit of APA 7 output

- Added docs/APA7-RESULT-AUDIT.md and updated docs/PLAN.md. Preserved pending P13k changes. No app, session or input edits. Read only the matching synthetic job metadata using psql. Compared stored DOCX parts and both three-page PDF renders with bundled Python, python-docx, pdfplumber and PDFium. Local links checked. No document text, identifiers or results committed.
- In-memory `node --input-type=module` replays with the scripted and ordinary offline providers and supplied diagnostic roles validated candidates targeting 2, 4 and 31 blocks. Replayed demo package contents matched the stored result. `pnpm exec vitest run tests/analysis.test.ts tests/presets.test.ts tests/layout.test.ts tests/table.test.ts tests/academic.test.ts` passed 57 tests. Diff reviewed with `git diff --check`. No release case advanced. Desktop Word and live OpenAI were outside this stored-result review.
- A READY demo result missed all 16 reviewed body paragraphs, title isolation and both source entries. Next build the R02 synthetic regression with expected roles, mixed direct styles and an implicit Normal style before relying on headings for P13j.

### 2026-12-20 — P13m live analysis failure investigation

- Local database metadata showed one failed analysis and two successful OpenAI structure calls. No response text was retained, so the exact reconciliation failure remains unconfirmed. No private content or keys were read.
- Updated packages/core/src/{contracts,plan}.ts, packages/intelligence/src/{analysis,openai}.ts, tests/openai.test.ts and docs/{ARCHITECTURE,PLAN}.md. Incompatible physical roles become unknown; invalid ID inventories fail with a specific safe diagnostic. See D20.
- `pnpm check` passed type checking and 176 tests after correcting test typing. Reviewed diff and ran `git diff --check`. Live retry, browser and renderer checks skipped. No formatting or rendering changes and live calls may incur cost.
- P13m remains ACTIVE pending confirmation. Restart the API/worker against the same database and retry the existing job. Unknown roles may reduce formatting coverage. P13j, P14 and release checks remain outstanding.

### 2026-12-20 — P13n formatting milestone

- Committed the reviewed pre-existing work as ee57988 after 176 offline tests passed. Added v3 APA prose and heading defaults, first-row detection, post-heading targeting, bounded whitespace cleanup and sparse page diagnostics. Original hard page breaks remain intact. Local read-only replay reached six scoped changes, eight native headings and one table border operation. Next verify native fonts and rendered output with regression coverage.
### 2026-12-20 — P13n local verification

- Updated packages/{core,docx,instructions,intelligence,preview}, apps/web/Summary.tsx, tests/{analysis.test,browser.integration,consistency.test,presets.test,preview.test}.ts, README and docs/{MVP,ACCEPTANCE,ARCHITECTURE,PLAN}.md. See D21. Adjusted two synthetic fixture assumptions about implicit sections and a leading paragraph.
- `pnpm check` passed types and 182 tests. `pnpm build:web` passed with directive warnings. Native `node --test --test-concurrency=1 tests/preview.integration.ts tests/api.integration.ts tests/browser.integration.ts tests/usage.integration.ts` passed 8/8. Final `pnpm test:preview` passed 5/5 after additional XML readback and whitespace safeguards. Browser, API and usage runs preceded those final checks. Reviewed changes and ran `git diff --check`.
- Read-only `node --input-type=module` replay with stored assignments and the original correction validated eight native headings, one table border operation, six scoped paragraphs, two normalized prefixes and otherwise identical extracted text. No reported font substitutions. Preserved hard breaks leave pages 2 and 4 sparse in the six-page PDF. No job writes or new provider requests. Desktop Word and Zotero unavailable. No release case advanced.
- Next test the conditional target with synthetic live OpenAI instructions. Confirm behavior for ambiguous languages and inherited numbering before release.

### 2026-12-20 — P13o profile independence

- Added packages/instructions/src/catalog.ts. Updated instructions exports, presets, resolution and review metadata, packages/{core,docx,intelligence,persistence,server}, apps/web/{Upload,Summary}.tsx, tests/{analysis,consistency}.test.ts, README and docs/{PLAN,MVP,ARCHITECTURE,ACCEPTANCE}.md. Preserved P13n. A synthetic profile using the same version as APA applied distinct fonts and retained original shading and gridlines.
- `pnpm check` passed strict typing and 185 offline tests. `pnpm exec vitest run tests/consistency.test.ts tests/analysis.test.ts tests/presets.test.ts` passed 45 tests. `pnpm build:web` passed with existing directive warnings. Native `node --test --test-concurrency=1 tests/browser.integration.ts tests/api.integration.ts tests/persistence.integration.ts` passed 11 tests. Profile switching was refined during the integration run and verified separately offline. Reviewed diff and ran `git diff --check`.
- No new live AI or desktop checks. The non-APA profile is test-only. New operation types still require adapter support. Next verify dynamic model schema and contextual targeting with synthetic live requirements in P13m.

### 2026-12-20 — P13p standalone titles and page breaks

- Updated packages/{core,docx,instructions,intelligence}, tests/{consistency.test,presets.test,browser.integration}.ts, README and docs/{PLAN,MVP,ACCEPTANCE,ARCHITECTURE}.md. Added initial label reconciliation, versioned prompt, APA v4 and guarded break removal. Preserved historical assignments and explicit overrides.
- `pnpm check` passed type checking and 189 tests. `pnpm build:web` passed with existing directive warnings. `node --test --test-concurrency=1 tests/browser.integration.ts tests/api.integration.ts tests/preview.integration.ts` passed 7 tests outside the outer sandbox after PostgreSQL shared memory and LibreOffice conversion were blocked inside it. Reviewed diff and ran `git diff --check`.
- Private local replay via Node using stored assignments and successful correction semantics removed two isolated breaks, verified Heading 1, retained 16 justified paragraphs and rendered four pages without missing fonts or sparse-page warnings. Review copies stay under session cleanup. No database changes. Mixed-content breaks are intentionally preserved. No live model or desktop Word run. Next verify the new prompt on synthetic examples in P13m. The earlier failed correction lacks a specific validation error.

### 2026-12-20 — P13q semantic sections, heading hierarchy and prose groups

- Committed prior P13p work as 4d4a0c5. Added packages/intelligence/src/structure.ts and updated packages/{intelligence,instructions,server,docx,core}, apps/web/Summary.tsx, tests/{analysis.test,consistency.test,openai.test,presets.test,api.integration,browser.integration,fixtures/provider}.ts, README and docs/{PLAN,MVP,ACCEPTANCE,ARCHITECTURE}.md. APA v5, analysis v4 and provider v9 separate section membership from block type. Reuse accepted assignments on follow-up.
- `pnpm check` passed strict typing and 193 offline tests. `pnpm build:web` passed with existing directive warnings. `node --test --test-concurrency=1 tests/browser.integration.ts tests/api.integration.ts tests/preview.integration.ts tests/persistence.integration.ts` passed 14 preview and persistence checks. The scripted fixture had targeted abstract text as body. Updated the demo to apply general prose rules to the introduction and check that abstract settings stay separate. `node --test --test-concurrency=2 tests/browser.integration.ts tests/api.integration.ts` passed the browser including structure summary, downloads and Undo. The API assertion still expected body and was changed to check both introduction and abstract. `node --test tests/api.integration.ts` then passed. Reviewed diffs and ran `git diff --check` successfully.
- Offline replay used stored structure predictions from the original with equivalent short justification and post-heading requests. Confirmed 16 justified paragraphs including both conclusion paragraphs, six centered major headings, two left-aligned subheadings, two isolated breaks removed, four rendered pages and no missing fonts. Review copies are private and subject to session cleanup. No changes to saved revisions or original files.
- Skipped live model and desktop Word checks. Mixed natural-language requests and unusual section names still depend on model interpretation. Next verify new targets with synthetic live examples in P13m.

### 2026-12-20 — Mandatory title-page separation

- Added P13v to docs/PLAN.md as a P15 dependency. Updated F04 in docs/MVP.md and the T02, T09 and T12 cases in docs/ACCEPTANCE.md.
- Read-only local check with Node and PDF.js confirmed the introduction starts on the same page as eight preceding title lines in both saved and replayed previews. The current protection for title blocks does not ensure a page boundary. Reviewed the diff and ran `git diff --check`. No application changes or new acceptance runs.
- Next build a synthetic unstyled title followed immediately by the introduction. Guard against false positives and duplicate blank pages. Keep the new checks NOT RUN until implementation is verified.

### 2026-12-20 — P13u prioritized for the preview and revision page

- Updated docs/{PLAN,MVP,ACCEPTANCE}.md. Reviewed docs/FORMATIGO.md and apps/web/{main,Summary}.tsx. The current summary groups rules and the counter measures follow-up requests. Neither measures verified formatting differences.
- Reviewed the diff and ran `git diff --check`. Planning only. Browser and comparison tests remain NOT RUN. Preserve the pending P13v title-page requirement.
- Next implement the synthetic comparison cases in T09. Inherited settings and repeated edits can inflate totals if measured from planned operations.

### 2026-12-21 — P13u verified changes on the results page

- Committed the preceding P13u and P13v planning changes as 1aca806. Updated apps/web/{main,Summary}.tsx and summary.css, packages/core/src/contracts.ts, packages/docx/src/{compare,compareParagraph,compareTable,inspect,pagination,paragraph,section}.ts, packages/server/src/worker.ts, tests/{comparison.test,compareParagraph.test,compareTable.test,api.integration,browser.integration,fixtures/docx}.ts, README and docs/{PLAN,MVP,ARCHITECTURE}.md. See D25. Coordinated separate paragraph, table and workflow implementations and reviewed the combined diff.
- `pnpm check` passed strict typing and 206 offline tests. `pnpm exec vitest run tests/comparison.test.ts` passed all four cases, including three paragraph edits counted once, a verified grid-to-minimal border change, inherited no-op, cell scopes, restoration and protected layout. `pnpm build:web` passed with existing directive warnings. `git diff --check` passed.
- `node --test --test-concurrency=1 tests/api.integration.ts tests/preview.integration.ts tests/persistence.integration.ts tests/usage.integration.ts` passed 15 of 16. The T03 cleanup assertion observed the concurrent browser test's changing renderer directory. `node --test tests/preview.integration.ts` passed all five in isolation. Keep these suites sequential. `node --test tests/browser.integration.ts` passed in Chromium with desktop and 390px mobile layouts. Checked examples, sources, keyboard navigation, partial and legacy reports, current files after failure, reload and Undo. Inspected synthetic screenshots under ignored artifacts/browser.
- No live AI, Safari, physical phone, Word or Zotero checks. Comparison covers supported properties only. Theme-dependent or ambiguous values remain unverified. Older results do not have comparison data. Next use synthetic live requests for P13m. P13v still needs title-page boundary detection and separation.

### 2026-12-21 — P13w single-column results and gallery

- Replaced the scrolling viewer, right-hand reports and APA reference UI in apps/web/{Preview,Summary,Upload,main}.tsx and {preview,summary,style}.css. Added per-operation comparison evidence in packages/core/src/contracts.ts and packages/docx/src/{compare,compareTable,inspect}.ts. Updated tests/{comparison.test,browser.integration}.ts, README and docs/{PLAN,MVP,ARCHITECTURE,ACCEPTANCE}.md. See D26.
- Initial pnpm check found a missing empty check list in the no-operation path. Fixed and reran `pnpm check` successfully (strict typing and 206 tests). `pnpm build:web` passed with existing directive warnings. `pnpm test:browser` passed twice using real synthetic DOCX and PDF files. Inspected desktop and 390px screenshots. Second run included thumbnail expansion, pointer swipe, arrow navigation, sticky downloads and no nested results scrolling. Verified table formatting, Undo, PDF hash and absence of old panels. `git diff --check` passed.
- Unchanged settings do not certify compliance. Legacy reports retain only available evidence. No new billing flow. No live AI, physical device, Safari, Word or Zotero checks in this UI pass. Release acceptance remains outstanding. Next exercise P13m with synthetic prose and heading requests, then P13v title-page boundary tests.

### 2026-12-21 — P13x collapsed improvements and prioritized checks

- Updated apps/web/{Summary.tsx,summary.css}, packages/core/src/contracts.ts, packages/docx/src/compare.ts, tests/{comparison.test,browser.integration}.ts, README and docs/{PLAN,MVP,ACCEPTANCE,ARCHITECTURE}.md. Replaced conflicting panel margins with layout gaps. Split missing baseline evidence from unreadable saved settings and linked one manual task to the latter. Legacy uncertain results remain neutral.
- `pnpm typecheck`, `pnpm exec vitest run tests/comparison.test.ts` (four before adding a fifth case), `pnpm check` (207 tests), `pnpm build:web`, `pnpm test:browser` and `git diff --check` passed. Checked collapsed categories, desktop and 390px form gap, keyboard toggles, all five status groups and review focus. Inspected phone screenshots. No live AI, Word, Safari or physical-device checks for this UI pass. Next exercise synthetic P13m requests and mandatory P13v title-page boundaries.

### 2026-12-21 — P13y clear formatting outcomes

- Updated apps/web/{Summary.tsx,summary.css}, tests/browser.integration.ts, README and docs/{PLAN,MVP,ACCEPTANCE,ARCHITECTURE}.md. Added green Fixed indicators to improvement and checklist rows. Clarified unchanged values, missing original evidence and old reports without change data. No change to rule execution.
- `pnpm typecheck`, `pnpm check` (207 offline tests), `pnpm build:web`, `pnpm test:browser` and `git diff --check` passed. Chromium verified checklist status order, marker placement and color at 390px, expanded differences and the desktop journey. No physical phone, Safari, Word or live AI run for this presentation change. Legacy uncertain records do not distinguish original and output uncertainty. Next exercise synthetic P13m requests and mandatory P13v title-page boundaries.

### 2026-12-21 — P13z numbered downloads and preview watermark

- Changed apps/web/{main,Summary,Preview}.tsx, packages/{persistence/src/index,server/src/api}.ts, tests/browser.integration.ts, README and docs/{PLAN,MVP,ACCEPTANCE,ARCHITECTURE}.md. Folded unknown original values into No change needed, kept uncertain output separate. Rank completed versions for both downloads. Strengthened the translucent preview-only domain overlay.
- `pnpm typecheck`, `pnpm check` (207 offline), `pnpm build:web`, `pnpm test:browser` and `git diff --check` passed. Verified DOCX names through rev5 with Undo, failures and reload, PDF names at rev1 and rev3 and clean artifact hashes. Inspected artifacts/browser/watermark.png. `node --test --test-concurrency=1 tests/persistence.integration.ts tests/api.integration.ts` passed nine storage tests, API fetch failed with EPIPE. Isolated `pnpm test:api` passed. No live AI, Safari, physical phone, Word or Zotero checks. Next exercise synthetic P13m requests and mandatory P13v title-page boundaries.

### 2026-12-22 — P13aa inferred style defaults and removals

- Updated packages/intelligence/src/{analysis,openai}.ts, packages/instructions/src/resolve.ts, packages/server/src/worker.ts, apps/web/Summary.tsx, tests/{analysis,openai,summary}.test.ts, tests/api.integration.ts, README.md and docs/{PLAN,MVP,ACCEPTANCE,ARCHITECTURE}.md. Added informal heading guidance, validated noncatalog defaults, scoped withdrawals, clear-standard, bounded context and a persistent review notice.
- `pnpm check` passed typecheck and 215 offline tests. `pnpm test:api` passed the synthetic worker, PostgreSQL and LibreOffice journey including APA replacement, preserved explicit settings, removal-only revisions and a byte-identical download after clearing the remaining defaults. `pnpm build:web` passed with Lucide directive warnings. `git diff --check` passed.
- No paid live call or private manuscript replay. Mock results verify processing only. Inferred settings can be incomplete or inaccurate. Whole compound rules are removed together. Browser and desktop Word checks deferred to release, with summary labels and notices tested offline. Next run the synthetic live sequence in the handoff.

### 2026-12-22 — P13ab page setup on title sections

- Updated packages/core/src/contracts.ts, packages/docx/src/inspect.ts, tests/{academic,analysis,layout}.test.ts, tests/{api,preview}.integration.ts and docs/{PLAN,MVP,ACCEPTANCE,ARCHITECTURE}.md. Share a setting-specific title exemption across rule expansion, planning and execution. Preserve landscape exceptions and visible first-page number restrictions.
- `pnpm check` passed typecheck and 216 offline tests. `pnpm test:api` passed with a synthetic title, four preset margins and sequential parsed 35 mm left and 40 mm right requests verified in downloaded DOCX. `pnpm test:preview` passed all five tests including table modes. Added PDF sheet measurement and reran `node --test --test-name-pattern="T02 isolated title" tests/preview.integration.ts` successfully. All three pages were A4. `git diff --check` passed.
- Page setup may reflow titles. No private manuscript processing or live calls for this deterministic rule change. No browser or desktop Word run, client unchanged and Word verification remains in P15. Next verify P13aa and P13m with synthetic live examples, then exercise title separation for P13v.

### 2026-12-22 — Plan and status review

- Reconciled docs/PLAN.md with `c413f31`, `61638fb` and the test history. Updated current references in README.md and docs/{ACCEPTANCE,ARCHITECTURE,FORMATIGO}.md. Assigned P16–P22 once to the seven unfinished tasks. P16 remains active. P17 is queued with offline evidence retained. P21 still lacks the full manual. No feature or acceptance outcome changed.
- `python3 /tmp/academy-plan-check.py` (temporary consistency check) and `git diff --check` passed. Verified 35 completed rows, seven unique replacements, one active task, dependency links and cycles, local document links, unchanged prior log and release record. Skipped application and live tests for documentation-only edits. Next run P16 on a synthetic DOCX and compare parsed settings with saved values.

### 2026-12-22 — P16 live instruction verification

- Tested `122f155` plus working-tree changes on macOS 27.2.1, Node 25.9.0, pnpm 10.33.1, Vitest 5.1.2, PostgreSQL 18.4 and LibreOffice 26.8.3.1. Used `openai-v10-gpt-6-luna`, APA 7 v5 (Times New Roman), synthetic inputs and isolated databases. Added tests/instructions.live.test.ts and documented opt-in execution in README.md. Updated docs/PLAN.md.
- A review identified that a prose removal for headingLevel could publish alongside a valid size request. Reproduced with `pnpm exec vitest run tests/analysis.test.ts` (one failure), restricted this removal to heading scopes in packages/intelligence/src/analysis.ts and reran all 39 cases successfully. `pnpm check` passed typecheck and 217 offline tests, skipping the two opt-in cases. `pnpm test:api` passed the native HTTP journey outside the sandbox. `git diff --check` passed.
- Sandbox shared memory restrictions prevented initdb. Outside the sandbox, exploratory `node --env-file=.env.local --test tests/instructions.live.ts` (before conversion to Vitest) passed both sequences with no instruction warnings. Final `ACADEMY_LIVE_P16=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/instructions.live.test.ts` passed both cases, 13 validated revisions in 96 s. Used Fastify injection, real worker and renderer, web summary calculation and downloaded word/document.xml.
- With no selected preset, “use APA7 formatting, justified text, headers 14pt” produced APA 7, explicit headings/fontSizePt 14 and prose/alignment justify. Both headings saved as 28 half-points and both paragraphs as w:jc=both. “use MLA instead of APA” dropped APA defaults and metadata, kept both edits and triggered the inferred-style notice. A separate TXT guide requesting MLA with a note supplying the overrides produced guide-attributed defaults and the same explicit values.
- Both paths restored 16 and 17 pt headings, retained justification, switched back to APA without inferred rules or notice, then restored 11 and 10 pt prose. Clearing the style preserved justification. Removing that last rule returned the exact original bytes. The protected 20 pt title retained its size and alignment. No requested edit was unsupported. Inferred settings can vary and require review.
- No visual browser, font fidelity, desktop Word or Zotero checks in this instruction test. Full T06, T07 and T09 release outcomes remain NOT RUN. Next run P17 across a structure chunk boundary.

### 2026-12-22 — P17 live structure verification

- Tested `909a25c` plus working-tree changes on macOS 27.2.1, Node 25.9.0, pnpm 10.33.1, Vitest 5.1.2, PostgreSQL 18.4 and LibreOffice 26.8.3.1 with gpt-6-luna and APA 7 v5 (Times New Roman). Added tests/structure.live.test.ts, shared the isolated worker and download setup in tests/fixtures/live.ts with tests/instructions.live.test.ts and updated README.md and docs/PLAN.md.
- `ACADEMY_LIVE_P17=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/structure.live.test.ts` outside the sandbox first failed in formatting. A temporary offline preflight with `pnpm exec vitest run tests/structure.live.test.ts` reproduced unresolved style inheritance. Defined the fixture's missing Heading2 style and reran the live command successfully in 26 seconds. No change to formatting safeguards.
- The synthetic Polish manuscript spanned two structure calls. Block 64 was a subsection heading and 65 its first paragraph. Checked both downloaded DOCX files for all seven native headings through level three despite conflicting styles, flowing numbered chapters and 71 prose paragraphs. The first revision justified all prose. The follow-up aligned only main chapter prose right, retaining justification in the introduction, conclusions and appendix. Seven first paragraphs lost their 720-twip indent, including one after an empty spacer. Assignments matched exactly and no additional structure request ran.
- Review found the summary omitted uncertain content. Updated apps/web/Summary.tsx and tests/summary.test.ts to report unclear top-level paragraphs and tables while excluding blank spacers, nested content and existing document warnings. The live separator remained unknown, had no rules, retained text without paragraph or run formatting and triggered the review notice in both summaries.
- `pnpm exec vitest run tests/openai.test.ts tests/consistency.test.ts tests/contracts.test.ts` passed 69 tests and `pnpm exec vitest run tests/summary.test.ts` passed two. After correcting the shared helper import, `pnpm typecheck` and `pnpm check` passed (218 offline, three opt-in tests skipped). `pnpm build:web` passed with existing directive warnings. Native `pnpm test:browser` passed the Chromium T09 regression. Reviewed changes and ran `git diff --check` successfully.
- The historical failure was not reproduced. Incompatible roles and malformed IDs remain covered by mocked responses only. Live classification can vary. P16's paid instruction sequences were not repeated during helper extraction. The new notices were checked through the summary calculation. No manual font, PDF layout, Word or Zotero review in P17. Release cases remain NOT RUN. Next reproduce the P18 short unstyled title immediately followed by an introduction.

### 2026-12-22 — P17 offline verification of incompatible roles

- Reviewed the original criteria and live evidence in `dd716e5`. Extended tests/openai.test.ts and updated docs/PLAN.md. Reversed the mocked assignment order within each chunk of fixture B and assigned incompatible roles to a paragraph and a table. Both remained unknown, received no rules and retained their exact XML. A separate data table changed its inside vertical borders from single to nil.
- `pnpm exec vitest run tests/openai.test.ts` passed 31 tests. After strengthening the XML assertions, `pnpm check` passed type checking and 219 offline tests. Reviewed the diff and ran `git diff --check`. Skipped the three paid opt-in tests because the existing live run covers the unchanged application and the new case requires deliberately invalid role choices. No renderer, browser or desktop checks for this test-only change. The historical live failure remains unexplained. Next reproduce the P18 shared title and introduction page.

### 2026-12-22 — P18 title separation

- Reproduced the shared page with tests/fixtures/title.ts before implementation. Native `node --input-type=module -e 'import {titleFixture} from "./tests/fixtures/title.ts"; import {openManuscript} from "@academy/docx"; import {prepareRevision} from "@academy/preview"; const input=titleFixture();const ms=await openManuscript(input);const result=await prepareRevision(ms,input); console.log(result.pages,ms.details.map(d=>d.text))'` reported one page including Wstęp and the prose.
- Native `node --test --test-name-pattern=P18 tests/browser.integration.ts` also reproduced the one-page download with a 12 pt request. Implemented D27 in packages/core/src/contracts.ts, packages/docx/src/{boundary,compareParagraph,inspect}.ts, packages/intelligence/src/{title,structure,analysis}.ts and apps/web/Summary.tsx. Added tests/{boundary,title}.test.ts, tests/fixtures/title.ts and tests/browser.integration.ts coverage. Updated README.md, docs/ARCHITECTURE.md and this tracker.
- `pnpm check` passed type checking and 234 offline tests. Focused runs caught an overly strict run-size count, PDF whitespace normalization and an unsafe punctuation-only opening. Corrected the assertions and made ambiguous openings require review. Verified title typography, logo, table, header, numbering, margins, inherited pagination, ordinary opening text, single native title and stale prior settings. `pnpm build:web` passed with existing directive warnings.
- Native `pnpm test:api` passed the worker journey and `pnpm test:browser` passed both Chromium journeys. Checked introduction, ordinary prose, abstract, contents, manual break, page-break-before, next-page section, protected field and lone title. Compared the exact normalized text per PDF page, saved DOCX properties and visible notices. Rechecked the introduction after a correction and Undo. These full runs preceded the last offline guard for older jobs.
- Final native `pnpm test:preview` passed five checks including table modes and title layout. `node --test --test-name-pattern=P18 tests/browser.integration.ts` passed again and saved eleven synthetic download pairs outside Git. Reviewed the changes and ran `git diff --check` and `git diff --cached --check`. Skipped the three paid opt-in tests because detection and pagination run locally with unchanged provider contracts. Unusual layouts can evade detection. Desktop Word is absent from Applications and `mdfind 'kMDItemCFBundleIdentifier == "com.microsoft.Word"'` found no installation. P18 remains BLOCKED pending comparison in Word as specified in the handoff. No formal release cases promoted.

### 2026-12-22 — P18 local Writer verification

- Used the requested LibreOffice Writer 26.8.3.1 for P18. Updated tests/title-writer.integration.ts, README.md, docs/ACCEPTANCE.md and docs/PLAN.md. The bundled Python UNO probe exited 137, so the test uses the installed headless Writer CLI with a temporary profile.
- Ran `node --test tests/title-writer.integration.ts` on all eleven synthetic pairs downloaded in the P18 browser run. Page text matched with default fonts, but a stricter font assertion exposed Liberation Serif substitution for Times New Roman. Reran with the preview font directories. All page counts, normalized page text and font sets matched, including Carlito and Times New Roman regular and bold. Default font discovery can still differ outside this profile.
- Edited prose in all temporary FODT copies and the abstract heading in one. Writer saved DOCX files and reopened them for PDF export. All edits persisted. Nine two-page results retained the title alone on page one, including adjustment and Undo. The ambiguous and single-title controls retained one page. No browser downloads were modified. No desktop Word or Zotero verification inferred from this run. T12 remains NOT RUN for P22. Next start P19.
- `pnpm check` passed type checking and 234 offline tests. Three paid tests stayed disabled because this verification uses existing synthetic downloads. Reviewed the diff and ran `git diff --check`. The app and browser test are unchanged since the previous run.

### 2026-12-24 — P19 requested editable contents

- Started from clean `96e1b8c`. Changed packages/core/src/{contracts,plan}.ts, packages/instructions/src/resolve.ts and packages/intelligence/src/{analysis,contents,openai}.ts for scoped, explicit English and Polish requests, provider checks and follow-up handling. Added D28 in docs/ARCHITECTURE.md, local steps in README.md and updated this tracker.
- Implemented field generation, ambiguity checks, validation and reporting in packages/docx/src/{compare,index,inspect,pagination,paragraph,toc}.ts, packages/preview/src/{index,pdf,toc}.ts, packages/server/src/worker.ts and apps/web/Summary.tsx. Tests changed in tests/{contents-analysis,preview,summary,toc}.test.ts, tests/{api,preview,toc-writer}.integration.ts and tests/fixtures/{docx,previewToc}.ts.
- `pnpm check` passed type checking and 258 tests. Three paid live cases remained disabled for this synthetic offline run. `pnpm build:web` passed with existing module directive warnings. Covered no request, editable and manual contents, uncertain placement, title boundaries, revisions, field tampering and missing or inconsistent PDF destinations.
- Native `pnpm test:api` passed both tests. Repeated `node --test --test-name-pattern=P19 tests/api.integration.ts` after the final changes. A stripped of its field produced one TOC for a Polish note and separately for a TXT guide. Checked both downloads against PDF body pages, the no-request control, an unrelated adjustment and exact Undo hashes.
- Native `pnpm test:preview` passed six checks including tables and three-level contents. Inspected page 2 with `pdftoppm -png -singlefile -scale-to 750 -f 2 artifacts/preview/toc.pdf /tmp/p19view`. Writer opened one index. Its first refresh and DOCX round trip lost the preceding manual break, moving the headings back a page. Isolated that boundary outside the field. Final `node --test tests/toc-writer.integration.ts` passed with fontconfig cache warnings. Writer changed Bibliografia to Literatura, refreshed, saved and reopened with entries on pages 2, 3, 3, 3 and 3.
- Reviewed the diff and ran `git diff --check` and `git diff --cached --check`. The browser suite was skipped because download coverage ran via HTTP and notices via summary tests. No Microsoft Word installation in Applications or result from `mdfind 'kMDItemCFBundleIdentifier == "com.microsoft.Word"'`. Nonstandard manual layouts, automatic numbering and reflow remain risks. Next run the desktop Word steps above. T05 and T12 release checks remain NOT RUN.

### 2026-12-25 — P19 local Writer verification

- Used LibreOffice Writer as requested for the local P19 check, following P18. Updated tests/toc-writer.integration.ts, README.md, docs/ACCEPTANCE.md and docs/PLAN.md. Application code is unchanged.
- `/Applications/LibreOffice.app/Contents/MacOS/soffice --version` reported 26.8.3.1. Native `node --test tests/toc-writer.integration.ts` passed with fontconfig cache warnings. Writer recognized a single three-level index. Initial PDF entries matched pages 2, 3, 3, 3 and 3. Renamed Bibliografia to Literatura, forced a page break before it, updated the index and saved DOCX. Verified one field, two visible occurrences of the new heading and no old heading. Reopened in Writer and verified the four-page PDF entries against the heading text and destinations on pages 2, 3, 3, 3 and 4.
- `pnpm check` passed type checking and 258 offline tests. Three paid tests remained disabled. Reviewed the diff and ran `git diff --check` and `git diff --cached --check`. No new browser or API run for this test-only change. Word may paginate differently. Desktop Word and Zotero remain unverified for P22 and T12 remains NOT RUN. Next check P20 Linux deployment prerequisites.

### 2026-12-25 — P23 paid MVP planning

- Updated docs/PLAN.md, docs/MVP.md, docs/ARCHITECTURE.md and docs/ACCEPTANCE.md. Added P24–P30 and made T14–T16 mandatory for P22. Locked documents have zero follow-ups. No price selected.
- Inspected apps/web/{Preview,main}.tsx, packages/server/src/api.ts and tests/browser.integration.ts. The canvas mark leaves clean preview bytes accessible. D29 replaces this design. Next implement P24 before protecting routes in P27.
- Reviewed `git diff -- docs` and ran `git diff --check`. Documentation only. Application tests, Stripe sandbox and release cases skipped because the new behavior is still planned.

### 2026-12-25 — Implementation order

- Reordered open work and completion criteria in docs/PLAN.md. Kept IDs, dependencies and statuses unchanged. P21 remains blocked outside the release sequence. Next start P24 with locked-session migration tests.
- Reviewed `git diff -- docs/PLAN.md` and ran `git diff --check`. Checked dependency order with Python. Application tests skipped for documentation-only changes. Clean preview bytes remain exposed until P27.

### 2026-12-25 — P24 migration

- Added packages/persistence/migrations/007.sql and registered it in packages/persistence/src/index.ts. Reviewed the migration fixture in tests/persistence.integration.ts. After sandbox shared memory denial, `node --test tests/persistence.integration.ts` passed 10/10 outside the sandbox with a private PostgreSQL cluster. Migration retained the previous deadline and counter. Next verify concurrent orders and unlocks.


### 2026-12-25 — P24 order and access verification

- Committed the prior planning work as `6a99485`. Added order and access transactions in packages/persistence/src/index.ts, packages/server/src/payments.ts, tests/fixtures/payment.ts and tests/payments.integration.ts. Documented test setup in README.md and access decisions in docs/ARCHITECTURE.md.
- `pnpm check` passed type checking and 258 tests, skipping three opt-in live OpenAI cases. `node --test tests/persistence.integration.ts tests/payments.integration.ts` passed 17/17 outside the sandbox. Verified concurrent reservations and confirmations, mismatch rejection, isolated access, restart, ten successful edits, rejection of an eleventh after replay and late payments after deletion or expiry. Reviewed the diff and ran `git diff --cached --check`.
- HTTP, rendering and browser checks deferred to P27 because these paths remain unchanged. Stripe sandbox and release cases await their adapters and deployment. Next test locked HTTP routes before connecting access checks. Clean previews still leak.

### 2026-12-25 — P27 preview and access integration

- Wired migration 008, server checks, private PDF delivery and both watermarked derivatives. The focused P27 HTTP case passed in the ongoing native run including landscape fixture C, failed rasterization and missing legacy derivatives. Inspected the original table zoom in Chromium. Next verify in-flight access loss, complete browser and native checks and review the diff.

### 2026-12-25 — P27 verification

- Changed packages/persistence/{migrations/008.sql,src/index.ts,src/usage.ts}, packages/preview/{package.json,src/index.ts,src/raster.ts,src/watermark.ts}, pnpm-lock.yaml, packages/server/src/{api,worker}.ts and apps/web/{Preview,Usage,main}.tsx and client.ts. Updated README.md and D31. Reviewed the separate renderer, HTTP and browser contributions together. Locked mode denies both clean downloads and edits. Unpaid legacy child jobs fail without changing the last result.
- Updated tests/{api,browser,payments,persistence,usage}.integration.ts, tests/{preview,watermark}.test.ts and tests/fixtures/{live,local,payment}.ts. `pnpm install --offline --frozen-lockfile --ignore-scripts` succeeded. `pnpm check` passed type checking and 260 offline tests. Three opt-in live OpenAI tests skipped. `pnpm build:web` passed with Lucide module directive warnings.
- Native runs used temporary PostgreSQL, sandboxed LibreOffice and synthetic documents. `node --test --test-concurrency=1 tests/persistence.integration.ts tests/payments.integration.ts tests/usage.integration.ts tests/api.integration.ts` passed 21/22 including all API cases. T13's response fixture lacked two required arrays. Updated the mock and ran `node --test --test-concurrency=1 tests/usage.integration.ts tests/preview.integration.ts` successfully (7/7), including T03 table modes and T08 timeout. After sharing the protected-pair helper, `node --test --test-name-pattern=P27 tests/api.integration.ts` passed 1/1. After adding legacy queue migration coverage, `node --test tests/persistence.integration.ts tests/payments.integration.ts` passed 18/18.
- Inspected all 25 synthetic marked pages in a contact sheet, including landscape, and compared the original and minimal-border zoom screenshots. Every page showed three marks. Table text, numbers and the change from full grid to minimal borders remained visible. Chromium checked both preview response hashes and the exact paid PDF. The initial browser run passed P18 and exposed a stale T09 usage step count. Included the watermark step and `node --test --test-name-pattern=T09 tests/browser.integration.ts` passed.
- Final `pnpm test:browser` passed 2/2 (T09 and P18). Reviewed mobile thumbnails and locked controls, the diff and `git diff --cached --check`. The legacy-only migration update was verified separately on an upgraded cluster. Stripe checkout and actual refunds await P25–P29. Live OpenAI, Word, Zotero and release checks remain unverified. Next test idempotent Stripe Checkout creation offline for P25.

### 2026-12-25 — P25 attempt storage and HTTP route

- Clean starting tree at a35cc97. Added migration 009, checkout service and optional HTTP route. The initial local PostgreSQL run was denied shared memory. Outside the sandbox `node --test tests/checkout.integration.ts` passed 1/1, including a dropped response and deletion during lookup. Next verify configuration, expiry and the Stripe adapter together.

### 2026-12-25 — P25 checkout verification

- Updated packages/persistence/{migrations/009.sql,src/index.ts}, packages/server/src/{api,checkoutConfig,payments,start,stripe}.ts, tests/{checkout.integration,checkoutConfig.test,persistence.integration,stripe.test}.ts, README.md, docs/ARCHITECTURE.md and this tracker. Reviewed the delegated Stripe transport and tests against D32 and exercised them through the checkout service with simulated HTTP and real PostgreSQL.
- `pnpm exec vitest run tests/stripe.test.ts` passed 5/5. `pnpm check` passed type checking and 266 tests with three opt-in live OpenAI tests skipped. Outside the sandbox `node --test tests/checkout.integration.ts tests/payments.integration.ts tests/persistence.integration.ts` passed 20/20 and `pnpm test:api` passed 3/3. Reviewed the diff and ran `git diff --cached --check` successfully.
- Sales disabled. No actual Stripe calls, HTTPS or device checks until P30. No browser, Word or Zotero run because UI and document generation are unchanged. Release cases remain NOT RUN. Next implement P26 signature checks and reconciliation, including missing IDs after an interrupted checkout.

### 2026-12-25 — P26 settlement

- Started clean at 658e14d. Added migration 010, persistence reconciliation, Stripe validation, settlement, configuration and Fastify wiring in packages/{persistence,server}. Reviewed delegated adapter and tests. Updated tests/{stripe.test,checkoutConfig.test,persistence.integration,settlement.integration}.ts.
- `pnpm typecheck` and `git diff --check` passed. `pnpm exec vitest run tests/stripe.test.ts tests/checkoutConfig.test.ts` passed 11/11. With native PostgreSQL outside the sandbox, `node --test tests/checkout.integration.ts tests/payments.integration.ts tests/persistence.integration.ts` passed 20/20 and `node --test tests/settlement.integration.ts` passed 6/6 including raw signatures, closed-browser restart, missing IDs and replay. No real payments. Next test browser checkout and refund recovery.

### 2026-12-25 — P28 and P29 checkout, refunds and support

- Reviewed delegated changes in apps/web/{Payment,Upload,main}.tsx, client.ts, style.css and tests/{checkout-browser,settlement}.integration.ts. Verified pricing, support, incomplete and failed checkout, provider outage, pending settlement, paid file hashes and refund recovery in Chromium. Reviewed ignored desktop and mobile screenshots. Updated migration 010, packages/persistence/src/index.ts, packages/server/src/{api,checkoutConfig,reconcile,settlement,start}.ts, tests/checkoutConfig.test.ts, README.md, docs/ARCHITECTURE.md and this tracker.
- Outside the sandbox, `node --test tests/settlement.integration.ts tests/checkout.integration.ts tests/payments.integration.ts tests/persistence.integration.ts` passed 33/33. Added a refund-before-confirmation test. Final `node --test --test-concurrency=1 tests/settlement.integration.ts tests/checkout-browser.integration.ts` passed 16/16 including both browser sizes, full and partial refunds, lease revocation, stale success, deleted and expired orders, retired attempts, duplicates and the operator command. Native tests used disposable PostgreSQL and simulated Stripe responses.
- `pnpm check` passed type checking and 271 tests. Three opt-in live OpenAI checks skipped. `pnpm build:web` passed with lucide-react directive warnings. No real Stripe, physical device, HTTPS, Word or Zotero checks. Those remain for P30 and P22. Release record stays NOT RUN. Next start P20 with a clean Linux rendering setup.
- Final native regression run outside the sandbox with `node --test --test-concurrency=1 tests/api.integration.ts tests/browser.integration.ts` passed 5/5, including T09 and P18. Reviewed the staged changes and `git diff --cached --check` passed.
