# AGENTS.md

Local-first MV3 browser extension (WXT + React + TS). Product and build plan: `docs/PRD.md`, `docs/build.md`.

## Tooling

- Package manager / runtime: **Bun** (version pinned in `package.json#packageManager`). Use `bun install`, `bun run <script>`, `bunx`.
- Install pinned, exact dependency versions (`bun add -d --exact pkg@x.y.z`), at least 7 days old.

## Quality gate (CI == pre-commit)

`bun check` is the single gate. It runs `scripts/check.ts`, which runs these in parallel and reports **every** failure with a fix command:

| Step      | Command                         | Auto-fix                       |
| :-------- | :------------------------------ | :----------------------------- |
| format    | `oxfmt --check`                 | `bun run fmt`                  |
| lint      | `oxlint --deny-warnings`        | `bun run lint --fix` (partial) |
| typecheck | `bun check --no-script`         | manual                         |
| test      | `bun test --pass-with-no-tests` | manual                         |

- Tests use **`bun test`** (`import { test, expect } from "bun:test"`), never Vitest/Jest. Name files `*.test.ts` next to the code under test.

- `bun run fix` applies all safe auto-fixes (format + lint).
- The last output line is always `CHECK PASSED` or `CHECK FAILED: <steps>`.
- Lint output uses oxlint's `agent` format locally and `github` annotations in CI.
- **Pre-commit** (lefthook, installed by `bun install`): auto-formats and lint-fixes staged files, re-stages them, then runs `bun check`. A failing check blocks the commit.
- **CI** (`.github/workflows/ci.yml`): runs `bun check` on every push to `main` and every PR. On failure, the job summary lists each failing step and its fix.

## Rules for agents

- Run `bun check` before you say a task is done. Do not hand off with `CHECK FAILED`.
- Never bypass hooks (`git commit --no-verify`, `LEFTHOOK=0`). Fix the cause instead.
- Do not disable lint rules or loosen `tsconfig.json` to make the check pass. If a rule is wrong for this project, change it in `.oxlintrc.json` with a reason, in its own commit.
- Lint config: `.oxlintrc.json`. Format config: `.oxfmtrc.json` (`docs/**` is excluded on purpose).
