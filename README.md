# AcademyFormat

AcademyFormat will format a student's existing Word document according to uploaded guidelines and notes. Students will inspect a preview, adjust the rules and download an editable DOCX. Basic table formatting is a release requirement.

The workspace contains shared contracts and synthetic DOCX experiments. See the [living implementation plan](docs/PLAN.md) for what works today, where to resume and the latest verification results.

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
