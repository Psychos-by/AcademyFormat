# Format My Work

**Your words, formatted for submission.**

Format My Work helps students apply formatting guidelines to Word documents, compare the result with the original and download an editable DOCX and a PDF. The planned public domain is `formatmywork.com`. The repository, package names and local database retain their existing technical names.

The workspace includes a React client, local API, worker, DOCX formatter and preview renderer. See the [living implementation plan](docs/PLAN.md) for what works today, where to resume and the latest verification results.

| Start here | Use it for |
|---|---|
| [Agent instructions](AGENTS.md) | Starting, tracking and handing off work |
| [MVP specification](docs/MVP.md) | User experience, supported features and boundaries |
| [Architecture](docs/ARCHITECTURE.md) | Component contracts, data flow and engineering decisions |
| [Implementation plan](docs/PLAN.md) | Ordered work, dependencies, progress and handoff log |
| [Acceptance tests](docs/ACCEPTANCE.md) | Fixtures, checks and release criteria |

To resume in a fresh session, ask the agent to read AGENTS.md and continue the next ready task in docs/PLAN.md. All essential project decisions should be recoverable from the repository.

## Local development

Use Node.js 25.9.0 and pnpm 10.33.1. From the repository root run

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm check
```

The initial install needs registry access unless the store is populated. Run `pnpm typecheck` or `pnpm test` separately for strict type checks or offline Vitest tests. No credentials or database are needed. Keep local inputs and generated outputs under ignored `private/` and `artifacts/` directories.

Run `node tests/probe.ts` to generate synthetic comparison documents in `artifacts/probe/`. See the [P02 comparison](docs/evidence/P02.md) for optional rendering commands. The probes only support their own generated inputs.

## Try the preview workflow locally

For the scripted demo on macOS, install the pinned dependencies above and have PostgreSQL tools (`initdb`, `pg_ctl`, `psql`) on PATH and LibreOffice installed under /Applications. Use synthetic data. From the repository root run

```sh
pnpm demo
```

Open [the demo](http://127.0.0.1:5178/) in a fresh tab. This starts the browser client, API, worker and disposable PostgreSQL cluster together. No running database, Docker, credentials or Playwright installation is needed for manual testing. The script creates three sample inputs in `artifacts/demo/`.

1. Choose `manuscript.docx` and both `guide-12.txt` and `guide-14.txt`. Click **Format document**.
2. On page 2 compare **Original** and **Formatted**. The report shows one changed paragraph and the winning guide. Its font size went from 11 pt to 14 pt. Follow-up requests start at zero.
3. Check that the marks remain visible when zooming. Downloads, changes and Undo stay locked. Checkout is disabled in this demo. Run `pnpm test:browser` with the prerequisites below to exercise the unlocked workflow with a test-only provider.
4. Use **Delete session** to start over. Ctrl+C stops the demo and removes its temporary database and session files. Generated sample inputs remain in the ignored directory.

**Formatting standard** starts empty. Select **APA 7** or **APA 7 (Polish)** to use it alone or with guides and instructions. Explicit settings take precedence and later corrections update matching properties. The standalone `apa7` shortcut still works. For a demo, select Polish APA 7 with the sample manuscript alone. Inspect the heading, table borders and checked rules. The browser test checks that a later body-text correction retains the table formatting.

### Reading the results

Open a thumbnail to compare the original and formatted pages, zoom, drag or navigate with arrow keys. Escape returns to the thumbnail. Use **Show all** for longer documents. After payment the sticky controls offer clean DOCX and PDF files.

**What improved** groups every verified difference from the original by category and before/after values. Each item counts once. Cell changes count toward their table. **Needs attention** highlights unresolved issues. Expand individual categories for before/after details. **What we checked** groups results by status first and source second. Use **See what to check in Word** to find settings we could not confirm in the final file. Compare them with the listed targets and request a correction if needed. **No change needed** includes matching settings and cases where the original value was unknown. Missing original values do not count as verified fixes. A green check and **Fixed** mark verified changes. Restart the API worker for newly generated results to include rule outcomes. Earlier results without this evidence show **No change report for this version**. The report follows the selected revision through Undo and reload. The allowance tracks successful follow-up requests separately.

Run `pnpm exec vitest run tests/comparison.test.ts tests/compareParagraph.test.ts tests/compareTable.test.ts` for the offline comparison cases. Use `node --test --test-concurrency=1 tests/api.integration.ts tests/browser.integration.ts tests/preview.integration.ts` with the native prerequisites for end-to-end checks. Run renderer suites one at a time because preview cleanup tests compare the temporary directory inventory.

### Adding a formatting standard

Add a versioned entry to the [profile catalog](packages/instructions/src/catalog.ts) with a unique ID, labels, aliases, description, optional review guidance and a map of role names to supported properties. Only declared settings are applied. The selector, API validator and model schema use the catalog. For example, a profile can specify `rules: {body: {fontFamily: "Arial", fontSizePt: 10}}` without any heading, page or table settings. Adding an operation type still requires application support and preservation tests. Run `pnpm exec vitest run tests/consistency.test.ts tests/analysis.test.ts tests/presets.test.ts` before rebuilding.

APA profiles v5 apply native heading levels, black text and consistent prose settings. A correction such as `Pierwszy akapit po tytułach musi być bez wcięcia` sets zero first-line indent on the first prose paragraph after each heading. Subsequent prose keeps its existing rules. Reprocess the original as a new job to replace an older profile and any earlier broad corrections. Existing results stay unchanged.

General instructions like `Justify the text` or `Wyjustuj tekst` cover ordinary paragraphs in the introduction, main text, conclusions and appendices. For a narrower change, name a section explicitly. A section-specific exception in the same request wins for that property. Later revisions reuse the accepted structure.

Run `pnpm exec vitest run tests/analysis.test.ts tests/consistency.test.ts tests/openai.test.ts` for section inheritance, scoped corrections and table regression. The macOS renderer uses a job-local Fontconfig cache for system and LibreOffice fonts. Check the summary for substitutions and interior pages with little text. Standalone section labels such as Podsumowanie become headings. An isolated page break after ordinary text, a list or a quote can be removed before a numbered main chapter or a level 2 or 3 heading unless a rule requires a new page. Breaks before unnumbered major headings and breaks embedded in text are preserved.

The app defaults to Times New Roman 12 pt and double spacing for regular text. Check the [automatic properties](packages/instructions/src/presets.ts) and [manual guidance](packages/instructions/src/apa.ts) separately. Profiles target student papers. They cannot certify compliance or rewrite citations. Check upper-right page numbers, protected sections, titles, references and missing fonts before submitting.

The demo recognizes these scripted instructions and specific blocks in the sample. Arbitrary instructions need live processing. The demo and the persistent development server below are separate. Bookmark the URL once processing starts. Open it in another tab of the same browser profile to see the latest result. Clearing cookies, deleting the session or stopping the temporary demo invalidates access. After unlock, the first result from `Thesis.docx` downloads as `Thesis_formatMyWork_rev1.docx` and `Thesis_formatMyWork_rev1.pdf`. Each successful adjustment gets the next number. Repeat downloads and Undo keep the selected version’s number. Download PDF saves the current formatted render without the preview watermark. Check fonts and pagination against Word before submission. Each unlocked session allows ten successful follow-up requests. Undo does not replenish them. New sessions expire 14 days after creation, with cleanup while the worker runs. The result shows the local deadline. Earlier sessions retain their original expiry.

### Browser checks

Run `pnpm exec playwright install chromium --only-shell` once for automated testing. Run `pnpm test:browser` for the synthetic browser journey using real conversion and temporary storage. It writes ignored screenshots to `artifacts/browser/`. Use `pnpm build:web` to check the client bundle in `apps/web/dist/`. See [P13 verification](docs/evidence/P13.md).

## Adapter checks

Run `pnpm exec vitest run tests/manuscript.test.ts tests/extract.test.ts tests/presets.test.ts` for DOCX integrity and guide handling. These are also part of `pnpm check`. To repeat an install from a populated store use `pnpm install --offline --frozen-lockfile --ignore-scripts`.

For the separate persistence tests, put PostgreSQL's `initdb`, `pg_ctl` and `psql` on PATH (tested with 18.4) and run `node --test tests/persistence.integration.ts` as a non-root user. This creates a disposable cluster under /tmp, listens on a private Unix socket, applies the migration, tests restart and removes its temporary files. It does not use a running database or require application credentials.

Run `node --test tests/checkout.integration.ts tests/settlement.integration.ts tests/payments.integration.ts tests/persistence.integration.ts` with the same prerequisites for offline checkout, migration and access checks. The Stripe transport is simulated. The mock purchase provider runs only in tests. There is no HTTP unlock endpoint.

### Optional Stripe sandbox

Checkout is disabled by default. For a separate test database and synthetic documents, set these server environment variables before `pnpm dev:api`. Never commit credentials or put them in the web client.

- `ACADEMY_STRIPE_TEST_KEY` must be a Stripe sandbox secret beginning with `sk_test_`. Live keys are rejected.
- `ACADEMY_STRIPE_WEBHOOK_SECRET` is the signing secret beginning with `whsec_` for this sandbox endpoint. Keep it separate from the API key.
- Optionally set `ACADEMY_SUPPORT_EMAIL` to a monitored public address shown before checkout. Without it the page directs testers to the sandbox operator.
- `ACADEMY_CHECKOUT_ORIGIN` is the canonical HTTPS origin of the app without a path or trailing slash. Use the same origin when opening the manuscript.
- Set one or both of `ACADEMY_PRICE_PLN` and `ACADEMY_PRICE_EUR` in positive integer minor units, at most eight digits. Omitted currencies are disabled. Keep the same sandbox account across restarts.

When configured, the server uses test-mode orders. Authenticated `POST /api/checkout` accepts only `{"currency":"PLN"}` or `{"currency":"EUR"}` and returns the hosted URL. Opening that URL can create sandbox payment activity. Stripe filters enabled methods by eligibility. Check card wallets, BLIK, Przelewy24 and EUR local methods in the sandbox before release. Both return paths reopen the original bookmark. **Do not enable sales.**

Register `POST /api/stripe/webhook` in the same dedicated sandbox for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired` and `charge.refunded`. Preserve the exact JSON request bytes and Stripe-Signature header through the HTTPS proxy. Keep the server clock synchronized. Webhook delivery and device eligibility remain unverified until P30.

The upload page reads `GET /api/prices`. Reopen the result in the original browser profile and use **Check payment** to reconcile an interrupted return. The authenticated `POST /api/payment` looks up the existing attempt. An incomplete checkout can resume with its original price. Wait for a pending payment to resolve before trying again. A new attempt requires over 31 minutes left on the manuscript. The original 14-day deadline always applies.

Run `node --test tests/checkout-browser.integration.ts` with the browser prerequisites for synthetic desktop and mobile journeys. The test intercepts the hosted page locally. No Stripe account is needed.

### Sandbox payment support

Use the dedicated test database after migration 010. Ask for the payment reference, amount, currency and approximate time. Never request a manuscript, bookmark cookie, card details or secret keys. Match the Stripe Checkout Session's client reference and metadata `attempt_id` to the order and attempt. Check failed webhook deliveries and retry delivery after correcting configuration.

With the server variables above and an explicit `DATABASE_URL`, run the following from the repository root. Supply the optional Checkout Session ID only to recover a missing binding after an interrupted creation. The command fetches current Stripe data and cannot initiate charges or refunds.

```sh
node packages/server/src/reconcile.ts ATTEMPT_UUID [CHECKOUT_SESSION_ID]
```

If no ID was recorded, check Stripe for that exact attempt before retrying. Never clear a binding or issue a replacement purchase on an ambiguous outcome. Use the private SQL query below to find unresolved charges.

```sql
SELECT reason, order_id, attempt_id, checkout_id, payment_id, amount, currency
FROM payment_review WHERE mode = 'test';
```

For a duplicate, verify the winning payment on the order and refund only the extra payment. For a late payment, refund the charge without recreating the session or extending access. Check prior refunds first and issue the remaining refund in the Stripe sandbox. Reconcile again and confirm that the row disappears. A partial refund leaves access unchanged. A full refund of the winning payment permanently locks clean downloads and edits for that session. Free previews and deletion remain available until expiry. Escalate unmatched records for manual investigation. Never edit access flags directly.

### Document limits

The DOCX reader currently accepts Transitional DOCX with UTF-8 XML, up to 25 MiB compressed, 100 MiB expanded, 2048 entries, 12 MiB per XML part, depth 128 and 300,000 elements plus attributes. It rejects encrypted packages, signed packages, macros and external relationships other than inert hyperlinks. Guide limits are 20 files, 10 MiB each, 200 PDF pages and 20,000 blocks or 1 million characters per file. TXT must be UTF-8. These checks do not replace process isolation or renderer limits.

## Table and analysis examples

Run `node tests/table-example.ts` to exercise the DOCX adapter with a synthetic Polish table, scripted analysis and preset. The original and result go to `artifacts/tables/`. See [table verification](docs/evidence/P05.md) for optional rendering commands.

Run `pnpm exec vitest run tests/analysis.test.ts tests/openai.test.ts` for offline analysis and mocked HTTP tests. The default suite never needs an API key. The worker creates a fresh analysis context per job and stores reusable results within the owning session. No live integration is required for local development.

## Local PDF previews on macOS

Install LibreOffice in /Applications and open the app once if macOS requires approval. The adapter launches `/Applications/LibreOffice.app/Contents/MacOS/soffice` directly. No PATH change, running office process or Codex runtime is required. The verified build is 26.8.3.1 on macOS arm64. The integration test needs macOS sandbox-exec, the standard nc utility and permission to bind a temporary loopback listener for its isolation check.

```sh
/Applications/LibreOffice.app/Contents/MacOS/soffice --version
pnpm check
pnpm test:preview
```

The default suite mocks the converter. The separate integration command launches the installed app under the project sandbox profile and writes synthetic PDFs to ignored `artifacts/preview/`. It requires a macOS terminal that allows launching sandbox-exec. Other platforms and failed sandbox launches produce an error. There is no unrestricted fallback.

Use `prepareRevision(manuscript, candidate, operations)` from `@academy/preview` to validate and render one revision. Use the immutable original and an empty operation list for its original preview. `publishRevision(store, lease, manuscript, candidate, operations)` publishes the validated DOCX and PDF together with two protected previews. Pass missing font names to the read-only summary. The comparison covers explicit DOCX font names and observed PDF names, including subset prefixes. It cannot certify layout parity with Word. See [preview evidence and limits](docs/evidence/P10.md).

### Protected delivery

Stop old API and worker processes before applying migration 008. Start the updated API and client together. Existing revisions without protected previews return 404 on preview requests. Their clean PDFs are never substituted. Pending unpaid edits from an older build are marked failed so the last successful result remains selected and a retry is possible after purchase within the attempt limit. The worker creates fresh image-only PDFs at 180 dpi with three translucent marks per page. Each render is limited to 500 pages, 240–4500 pixels per side, 8 megapixels per page and 32 megapixels per source image. The rasterizer allows 120 seconds per PDF and 64 MiB each for input and output. A failed preview prevents publication.

Under `/api/revisions/:id/`, `preview` and `original-preview` serve only marked images in PDF format. The paid routes `download` and `download-pdf` serve the validated DOCX and clean formatted PDF. All require a live owner credential and current revision. Only a failed initial job can be retried while locked, with its stored settings. Run `pnpm exec vitest run tests/watermark.test.ts` for image checks and `node --test tests/api.integration.ts tests/persistence.integration.ts` for locked HTTP and storage checks.

## Layout and typography

Run `pnpm exec vitest run tests/title.test.ts tests/boundary.test.ts` for title detection, saved Word properties and preservation. With the browser integration prerequisites, `node --test --test-name-pattern=P18 tests/browser.integration.ts` checks the summary and downloaded page contents in Chromium. It saves matching synthetic DOCX and PDF files under `artifacts/browser/title/`. Then run `node --test tests/title-writer.integration.ts` on macOS with LibreOffice installed in Applications. Writer opens the eleven synthetic downloads using the preview font directories. The test compares page text and fonts, edits temporary flat XML copies, saves them as DOCX and reopens them to check the edits and pagination. Separately compare the DOCX files in Word Print Layout with their matching PDFs for release check T12. The missing-break examples should start the next content on page two, including after correction and Undo. Existing boundaries should still give two pages. The single-title and ambiguous examples should stay on one page.

Run `pnpm exec vitest run tests/layout.test.ts tests/paragraph.test.ts tests/section.test.ts` for the focused layout checks. The native `pnpm test:preview` suite also creates `artifacts/preview/layout-formatted.docx`, `layout-original.pdf` and `layout-formatted.pdf`. These synthetic examples use supplied block roles and run without a model key. See [layout evidence](docs/evidence/P06.md).

Local development and testing use native Node.js, PostgreSQL and LibreOffice. Docker Compose is reserved for the VPS deployment track.

### Editable contents

Use “Add a table of contents” or “Dodaj spis treści” in the note, or provide a guide requiring one. The formatter uses levels 1–3, keeps existing fields and flags possible manual lists and ambiguous placement. Check the review messages and refresh the entire table in Word after editing. Page numbers are checked against the generated PDF.

Run `pnpm exec vitest run tests/contents-analysis.test.ts tests/toc.test.ts tests/preview.test.ts` offline. With the native prerequisites above, `pnpm test:preview` saves synthetic `artifacts/preview/toc.docx` and `toc.pdf`. Run `node --test --test-name-pattern=P19 tests/api.integration.ts` with PostgreSQL installed for the note, guide, follow-up, Undo and no-request journeys. Run `node --test tests/toc-writer.integration.ts` for the LibreOffice edit check. It installs a test-only Basic routine in a temporary profile, renames Bibliografia to Literatura, moves it from page 3 to page 4, updates the index, saves DOCX and reopens it for PDF comparison. The profile is removed afterwards.

For desktop Word, open a copy of the synthetic pair in Print Layout. Check all five entries against the headings on pages 2 and 3. Rename Bibliografia, move it to a new page, update the entire table, save and reopen. Check that the new text and page number appear once in the contents, the title stays isolated and the field remains editable. Record the Word version, fonts and differences in the plan.

## Local API and worker

With a native PostgreSQL server running on its default macOS socket, create a dedicated development database once. From the repository root run

```sh
createdb -h /tmp academyformat
pnpm dev:api
```

The server applies migrations, listens on `127.0.0.1:3000` and runs one background worker. Set `DATABASE_URL` to use a different dedicated database or `PORT` to change the listener. Keep the same database and ignored `private/artifacts/` directory across restarts. Stop with Ctrl+C. Stop older workers before migration 003, which cancels unfinished legacy jobs. Use a fresh database for local testing.

In a second terminal run `pnpm dev:web` and open [the development client](http://127.0.0.1:5173/). When overriding `PORT`, set it in both terminals so the Vite proxy reaches the API. Keep the web server and database local.

Default offline mode uses native Word style IDs (Heading1–3, Normal, Title, Caption, Quote and Bibliography), sections, footnotes and table candidates. Untagged paragraphs can remain unclassified. Protected tables are skipped. Unconfirmed headers allow safe whole-table typography only under the APA defaults. Other instruction text remains unsupported offline. The HTTP tests use a scripted provider to exercise changes without network calls. Live processing requires explicit `ACADEMY_PROVIDER=openai`, `OPENAI_API_KEY` and `OPENAI_MODEL` in the server environment. That mode sends structure previews, requirements and conflicting candidate rules to OpenAI. Use synthetic data for local work. For a live test use a separate dedicated database, a new tab and an API terminal with the key and a compatible Responses model ID already exported. Keep the provider fixed for the lifetime of the database and sessions. Avoid putting secrets in Vite variables or source files. The server reads the process environment directly.

```sh
# API terminal only, after setting DATABASE_URL, OPENAI_API_KEY and OPENAI_MODEL
ACADEMY_PROVIDER=openai pnpm dev:api
```

Confirm the client shows **OpenAI** before uploading. Live calls may incur charges. See [the plan](docs/PLAN.md) for instruction checks (P16), structure checks (P17) and release verification (P22).

To repeat P16, set `ACADEMY_PROVIDER=openai`, `OPENAI_MODEL` and `OPENAI_API_KEY` in an ignored local `.env.local` file or export them and omit `--env-file=.env.local`. With the native PostgreSQL tools and LibreOffice installed, run the following from the repository root.

```sh
ACADEMY_LIVE_P16=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/instructions.live.test.ts
```

This opt-in test sends synthetic inputs to OpenAI and incurs API charges. It runs two independent sessions in disposable databases, checks the summary and inspects downloaded DOCX files after each request. No running server is needed. Leave `ACADEMY_LIVE_P16` unset for ordinary offline tests.

To repeat P17 with the same prerequisites, run the following separately. It sends a synthetic Polish manuscript to OpenAI in two structure requests and checks downloaded Word formatting before and after a scoped correction. It uses a disposable database and incurs API charges. Leave `ACADEMY_LIVE_P17` unset for offline tests.

```sh
ACADEMY_LIVE_P17=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/structure.live.test.ts
```

If OpenAI analysis fails, keep the session open. Check the [API billing balance](https://platform.openai.com/settings/organization/billing/overview) for exhausted credits or the applicable organization, project or key limit for spending errors. Wait for temporary rate limits to clear. See [OpenAI error codes](https://developers.openai.com/api/docs/guides/error-codes). After resolving the issue, use **Retry** on the same job. Each revision has three attempts total. Live retries can incur charges.

Run `pnpm test:api` for the HTTP integration test with native PostgreSQL tools and LibreOffice. It creates a separate temporary cluster, uses loopback HTTP and synthetic fixtures, and requires no API key or running database. See [API usage and checks](docs/evidence/P13a.md).

## Internal AI usage dashboard

Migrations through 006 run at API startup. Stop older workers before upgrading. Usage recording is automatic. To enable the dashboard API, configure a separate random `ACADEMY_USAGE_KEY` (32–128 URL-safe letters, digits, underscores or hyphens) in the API environment. Never reuse an OpenAI key. For a local macOS demo, the following copies a fresh dashboard key to the clipboard without printing it.

```sh
export ACADEMY_USAGE_KEY="$(openssl rand -hex 32)"
printf %s "$ACADEMY_USAGE_KEY" | pbcopy
pnpm demo
```

Open [demo usage](http://127.0.0.1:5178/usage) and paste the key. For the persistent database use the same environment setup with `pnpm dev:api` and the usual `pnpm dev:web` in another terminal, then open [local usage](http://127.0.0.1:5173/usage). The demo uses an offline provider with zero spend and temporary data. Route /usage to the SPA on deployment. Use HTTPS beyond loopback, restrict operator access and keep credentials out of proxy logs.

- Leave Job ID empty for active days in the past 30 UTC days. Each document session with worker activity counts once per day, including offline work. There are no customer accounts.
- Copy the UUID after `?job=` in the document bookmark or enter a revision UUID. Select **View usage** to load or refresh. Expand a revision to see each attempt, chunk, outcome, model, price version and local step. Document totals include failed and undone work. **Clear** removes the report and key from the page.
- Deleted or expired sessions lose detailed lookup. Anonymous daily totals remain. Earlier calls cannot be backfilled. A dash means no token data. Unknown costs are excluded from numeric subtotals. Local reuse costs zero. Cache reads and writes are included in input and priced separately.
- The API accepts `POST /api/admin/usage` with a bearer key and JSON `{}` or `{"jobId":"<uuid>"}`. Cost and reserved amounts are integer billionths of a US dollar. The key stays out of URLs and browser storage. The endpoint is disabled without a key.

Standard text prices are a dated snapshot in [pricing.ts](packages/server/src/pricing.ts) from OpenAI model cards for [4o](https://developers.openai.com/api/docs/models/gpt-4o), [4o mini](https://developers.openai.com/api/docs/models/gpt-4o-mini), [4.1](https://developers.openai.com/api/docs/models/gpt-4.1), [4.1 mini](https://developers.openai.com/api/docs/models/gpt-4.1-mini), [5](https://developers.openai.com/api/docs/models/gpt-5), [5 mini](https://developers.openai.com/api/docs/models/gpt-5-mini), [5 nano](https://developers.openai.com/api/docs/models/gpt-5-nano), [5.2](https://developers.openai.com/api/docs/models/gpt-5.2), [5.4](https://developers.openai.com/api/docs/models/gpt-5.4), [5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini), [5.4 nano](https://developers.openai.com/api/docs/models/gpt-5.4-nano) and [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna). Match the configured model ID exactly. For new models, dated IDs or changed rates, set a versioned override with USD per million tokens, up to three decimals. The following illustrates configuration for gpt-5-mini.

```sh
export ACADEMY_PRICING='{"model":"gpt-5-mini","version":"standard-2026-12-18","input":0.25,"cached":0.025,"output":2}'
```

For `OPENAI_MODEL=gpt-6-luna`, leave `ACADEMY_PRICING` unset to use standard rates per million tokens of $0.10 input, $0.01 cache reads, $0.125 default 30-minute cache writes and $0.50 output. The optional override field `write` replaces the built-in cache-write rate. Each input token is charged once under [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching). The app uses the default cache lifetime. Earlier calls retain their original estimates.

Optional `ACADEMY_REVISION_USD`, `ACADEMY_DOCUMENT_USD` and `ACADEMY_DAILY_USD` set independent estimated spending limits in dollars. Omit for unlimited. Apply identical settings to all workers and restart after changes. A request reserves its serialized byte count plus 1024 as estimated input tokens at the higher of the ordinary and cache-write rates and the maximum output allowance. This can reject calls that would have fit. Missing usage keeps the reservation. Unpriced models show unknown cost and require explicit pricing to start with limits. Estimates exclude tier changes, special context rates, add-ons, taxes and discounts. Reconcile with the provider before using for billing.

Run `node --test tests/usage.integration.ts` with local PostgreSQL and LibreOffice and `pnpm test:browser` with Chromium. Both use synthetic usage without contacting OpenAI.

In OpenAI mode, notes and uploaded guides may request a style outside the preset catalog, for example “Use MLA instead of APA”. The model estimates supported layout settings from its knowledge. Verify these against your guide. The app does not fetch a manual or convert citations. Explicit settings survive style switches. Try “Restore the original heading font sizes” to withdraw a rule or “Remove the style” to drop style defaults while keeping explicit settings. Restart the API worker after updating the provider.
