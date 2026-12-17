# AcademyFormat implementation tracker

Read [agent instructions](../AGENTS.md), [scope](MVP.md), [contracts and decisions](ARCHITECTURE.md) and [test cases](ACCEPTANCE.md). This file is the authoritative progress record. Update it in the same change as implementation work.

## Current handoff

| Field | Current value |
|---|---|
| Last update | 2026-12-17 |
| Phase | P01–P03 DONE. No release candidate yet. |
| Resume at | P04. Inspect synthetic A–C from immutable inputs and map stable public IDs to private DOCX anchors. P08 and P11 are also ready. |
| Next technical decision | P04. Choose and test bounded ZIP extraction and XML parsing before handling uploads. Keep the P02 probes fixture-only. |
| Last verification | 2026-12-17. Frozen offline install in a clean copy, strict type check and 42 tests passed. See [DOCX evidence](evidence/P02.md). |
| Blockers | None for P04. Font cache warnings, renderer isolation, Docker, live OpenAI, Word and Zotero remain later checks. |
| Working tree | Local main tracks origin/main at b955b75. Documentation and implementation changes are local and uncommitted. |

## How to track work

Use TODO, ACTIVE, BLOCKED or DONE. A TODO row is ready when all dependencies are DONE. Prefer one ACTIVE task per agent. Replace the dash in the evidence column with paths to relevant code/tests and the session log date or evidence file. Record partial outcomes even if the task remains open. Update the handoff above whenever work pauses. Never infer a pass from an installed dependency.

## Work breakdown

| ID | Status | Depends on | Deliverable and exit criteria | Evidence |
|---|---|---|---|---|
| P01 | DONE | — | Bootstrap pnpm TypeScript workspace, minimal core and DOCX modules, offline Vitest, type checks, local artifact and secret ignores. Pin tool versions and document verified setup/test commands. | packages/, tests/workspace.test.ts, README.md, 2026-12-17 log |
| P02 | DONE | P01 | Build synthetic A–C fixtures. Compare library and selective OOXML edits on no-op, paragraph font and visible grid-to-minimal changes. Record automated T01, T03, T04 subset and D01 decision with reproducible commands. Track desktop verification separately in P15. | [Comparison](evidence/P02.md), D01 |
| P03 | DONE | P02 | Define shared schemas for stable IDs, roles, source locations, rules, conflicts, capability flags, operations and revision states. Test invalid targets, absent/false/zero and deterministic planning in T02, T07. | packages/core/src, tests/contracts.test.ts, D02, 2026-12-17 log |
| P04 | TODO | P03 | Build production DOCX inspector, private anchors, copy-on-write adapter and integrity validator. Verify automated T01 and corruption cases from T08 before expanding formatting. | — |
| P05 | TODO | P04 | Implement F05 first. Exercise all basic table modes, cell-level overrides, header repeat and preservation on B/C. Pass T03 and T04 XML checks. Preview checks follow in P10. | — |
| P06 | TODO | P05 | Implement F01–F04 layout, typography, paragraphs, native styles and protected sections using supplied role maps. Pass T02 and rerun T03–T04. | — |
| P07 | TODO | P06 | Implement F06–F08 captions, footnotes, bibliography, simple page numbering and existing TOC handling. Pass automated T05. | — |
| P08 | TODO | P03 | Implement DOCX, text-PDF and TXT guide extractors, provenance, preset subsets F09 and rule resolution. Build D. Verify T06 including conflicts and unsupported formats. | — |
| P09 | TODO | P08 | Implement OpenAI and fake adapters, independent role and requirement analysis, chunk reconciliation, corrections and caching. Pass offline T07 and verify AI reuse rules from T09. | — |
| P10 | TODO | P05 | Add isolated LibreOffice renderer and internal PDF artifacts. Render candidate copies, check fonts and visual T03–T04, test T08 failure paths. Document reproducible renderer setup. | — |
| P11 | TODO | P03 | Add PostgreSQL, migrations, session-scoped artifact storage, revision records, leased worker queue and cleanup. Exercise T11 and storage portion of T10. | — |
| P12 | TODO | P07, P09, P10, P11 | Integrate API, worker, immutable revisions, review/resume and authorized downloads. Test T08–T11 via API, including retries, invalidation and deletion races. | — |
| P13 | TODO | P12 | Build React upload and progress flow, source/conflict review, role correction, settings, original/formatted preview, history and download. Pass T09 in browser. | — |
| P14 | TODO | P13 | Complete Docker Compose startup, documented limits, isolation, expiry, provider disclosure and error handling. Build E, run automated T01–T11 from clean setup and link results. | — |
| P15 | TODO | P14 | Verify release candidate. Run live synthetic OpenAI checks, desktop Word and Zotero checks, T01–T12, and document limitations. Fill release record below. No release with unverified required cases. | — |

Dependencies allow independent work on guides, rendering and persistence once their contracts exist. If a task grows, split it into numbered subtasks here, retain its parent exit criteria and document remaining work.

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

### Entry template

- Date, task IDs and status changes
- Changed paths and decision IDs
- Verification commands, results, evidence paths and skipped checks
- Blockers, remaining work and precise next action
