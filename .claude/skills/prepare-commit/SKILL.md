---
name: prepare-commit
description: Prepare a Conventional Commit for the staged changes – message with body and trailer, file statistics, green checks – and commit it. Use before every commit.
---

# Prepare a commit

Rules: CLAUDE.md rules 2, 3, 6, 8 and 9.

1. **Check the branch.** `git branch --show-current`. Never commit on `main` or `develop`; work branches are `feature/*`, `release/x.y.z` and `hotfix/x.y.z`.
2. **Check the state is green.** Every commit is green (rule 6). Run the checks that exist for the touched area:
   - always: `pnpm lint`, `pnpm test`, `pnpm build`;
   - `apps/api`, migrations or `packages/shared` touched: `pnpm test:integration`;
   - user flows touched: `pnpm test:e2e`;
   - dependencies, workflows, Dockerfiles or compose files touched: `pnpm check:pinning` (see the `check-pinning` skill);
   - `.d2` files touched: `pnpm docs:diagrams:check`.

   If a script does not exist yet, say so in the report instead of improvising a replacement.

3. **Red phase is not committed.** For new behaviour the failing test run was shown in the report before the implementation; the test and the implementation go into the same commit.
4. **Stage deliberately.** One concern per commit (rule 2): if the staged change mixes concerns or exceeds about 400 changed lines without translation JSON, lockfile and generated files, split it – `git restore --staged` and stage piece by piece; only an indivisible change may be larger, and its body says why. Stage only files that belong to this change. Never stage `.env*` (except `.env.example`), `secrets/`, `.data/`, keys, `.claude/settings.local.json` or build output. Show `git diff --cached --stat`.
5. **Write the message** in English to a file **outside the repository** (the session scratchpad or the temp directory):

   ```
   type(scope): imperative subject, lower case, no full stop, max 72 chars

   Why the change is needed (the problem or requirement).

   What changes, in a few lines or a short list.

   BREAKING CHANGE: what breaks and how to migrate   (only if breaking; also add "!" after the scope)

   Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
   ```

   - `type`: feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert.
   - `scope` (rule 2): `web`, `api`, `db`, `shared`, `e2e`, `docs`, `ci`, `deps`, or a feature such as `goals`, `exemption`, `households`, `auth`. For repository tooling: `claude`, `tools`, `release`.
   - Breaking for FinTrack: removed or renamed API endpoints, fields or error codes; a migration that needs a manual step; a removed, renamed or newly required environment variable; changed defaults that self-hosters notice. A breaking change also needs an entry under "Notes for self-hosters" in `CHANGELOG.md`.
   - No personal names, no secrets, no personal data in the message.

6. **Validate** the message: `pnpm exec commitlint --edit <file>` (once commitlint is installed; if not, say so).
7. **Commit** with `git commit -F <file>` – never an inline multi-line `-m` (Windows PowerShell 5.1). Never `--no-verify`.
8. **Verify** the commit: `git log -1 --format="%an <%ae>%n%n%B"` – the author is the owner's noreply address (set globally; never change it) and the `Co-Authored-By` trailer is present.
9. **Report.** Commits on work branches need no prior approval (rule 3), but every commit is listed in the report to the owner: hash, subject, `--stat` summary and one sentence on why.
