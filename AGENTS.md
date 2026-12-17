# Working on AcademyFormat

## Start each implementation session

1. Read [docs/PLAN.md](docs/PLAN.md), including the current handoff and recent log. Check git status and relevant diffs. The working tree may contain uncommitted work from another session. Preserve unrelated changes.
2. Read [MVP scope](docs/MVP.md), [architecture](docs/ARCHITECTURE.md) and the [acceptance cases](docs/ACCEPTANCE.md) for the task. Reconcile recorded progress with the files and tests before resuming.
3. Continue the current task if possible. Otherwise select the first ready task whose dependencies are done. Mark it ACTIVE in the plan before editing. If blocked, record the exact blocker and proceed with independent ready work.
4. Work in small, testable increments. Use the existing package manager and pinned versions once established. Document actual setup and test commands in README.md as they become available.

## During implementation

- Keep docs/PLAN.md as the single record of task status. Update it at each completed milestone and before stopping, including partial work. No separate chat-only checklist.
- The MVP requires basic formatting of existing tables, including visible border changes. Never mark the formatting engine or MVP complete on paragraph-only tests.
- Keep provider, file-format and renderer details behind adapters. OpenAI proposes typed rules and block roles. Application code validates and executes only supported operations.
- Always start revisions from the immutable original. Never reconstruct a thesis from AI text. Preserve inline emphasis, numbers, references, fields, equations and media. Fail closed on unexplained differences.
- Use synthetic or explicitly authorized anonymized fixtures. Keep real student files, extracted text, model responses containing private data, secrets and generated artifacts out of Git and logs. Default tests run offline with a mock provider.
- Record consequential technical decisions and alternatives in docs/ARCHITECTURE.md. If scope changes, update the specification, plan and tests together. Never silently narrow the MVP to make a test pass.

## Finish or pause

- Run relevant tests and review the diff. Record exact commands, outcomes, skipped checks and reasons. A code change alone is insufficient evidence of completion.
- Update the task row and replace the current handoff in docs/PLAN.md. Append a dated session log entry. Include changed paths, outstanding risks and one concrete next action. Use a commit reference only when one exists.
- DONE requires the row's exit criteria and evidence. Keep unverified tasks ACTIVE or BLOCKED. Mark acceptance cases PASS only for actual runs. Reopen affected cases after relevant changes.
- In the reply, summarize progress, verification, blockers and next task. Avoid overwriting other agents' updates when merging work.
