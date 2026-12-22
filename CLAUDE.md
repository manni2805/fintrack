# CLAUDE.md – working agreement for the `fintrack` repository

This file is read by Claude Code at the start of every session and by every subagent that works in this repository. It is binding. The owner is `@manni2805`; Claude writes the code, the owner reviews and approves.

## Project

- **FinTrack** is a self-hostable, open-source app for saving. It manages savings goals and savings rates, manually maintained accounts (no online banking), tax exemption orders (Freistellungsaufträge) and households shared with other people. It runs in a home lab.
- FinTrack is the first app of a collection of everyday apps and the first consumer of the design system **Pane** (`@manni2805/pane`, repository `manni2805/pane`).
- The **specification** is in `docs/reference/` (screens, data model, API) and the ADRs in `docs/adr/`. Where the specification and the published Pane package disagree, the Pane package wins; report the difference.
- License: **AGPL-3.0-or-later** (changed from Apache-2.0 on 2026-12-08, before any release). Dependencies must be compatible with it (MIT, ISC, BSD, Apache-2.0, LGPL, OFL fonts are fine; check anything else and report it). The web app must offer users a link to its source code (AGPL section 13), e.g. under Settings → About. Pane stays Apache-2.0. **Bank logos never go into this repository** (each has its own license and is a trademark). The Geist fonts come with Pane (OFL-1.1).

## Stack

| Area            | Choice                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------- |
| Frontend        | Angular 22 PWA – standalone components, signals, zoneless, `strictTemplates`                 |
| Design system   | `@manni2805/pane`, pinned exactly; its brand book and component docs are binding             |
| i18n            | Transloco; German and English; formats `de-DE` / `en-GB`; currency always EUR                |
| Backend         | NestJS 12, TypeORM, PostgreSQL only; migrations, never `synchronize`                         |
| Shared code     | `packages/shared`: API types, error codes, enums                                             |
| Runtime         | Node.js 26 LTS – exact version in `.nvmrc` and `engines`                                     |
| Package manager | pnpm workspace, pnpm installed globally via npm (no corepack); exact version in `packageManager` |
| Tests           | Angular default runner (Vitest) for web; Vitest with `unplugin-swc` for api (ADR 0008); Testcontainers for PostgreSQL; Playwright for E2E |
| Operations      | Docker Compose (`web`, `api`, `postgres`; Mailpit in development), images pinned by digest   |
| Diagrams        | D2 with the TALA layout engine, pinned binary verified by checksum                           |
| Git hooks       | lefthook + commitlint                                                                        |

Development happens on Windows (PowerShell, nvm4w) and in CI on Linux. **Every script must run on both**: write tooling as Node scripts (`tools/*.mjs`), never as bash-only commands in `package.json`.

## Layout

```
apps/web/            Angular PWA (features per folder, FinTrack building blocks, i18n files)
apps/api/            NestJS API (modules per feature, migrations, CLI commands)
packages/shared/     types and error codes shared by web and api
e2e/                 Playwright tests (per language project)
tools/               cross-platform Node scripts (pinning check, D2, E2E runner, Git hook helpers)
docs/                Diátaxis docs, arc42 architecture, ADRs, reference, diagrams
.claude/             shared Claude Code settings, hooks, skills and agents
```

## Commands

| Command                                           | Purpose                                                                             |
| ------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                  | install exactly what the lockfile says                                              |
| `pnpm lint` / `pnpm format`                       | ESLint and Prettier check / Prettier write                                          |
| `pnpm test`                                       | unit tests of all packages                                                          |
| `pnpm test:integration`                           | API integration tests against PostgreSQL and Mailpit (Testcontainers, needs Docker) |
| `pnpm test:e2e`                                   | Playwright end-to-end tests against the production images (needs Docker)            |
| `pnpm build`                                      | build all packages                                                                  |
| `pnpm check:pinning`                              | fail on version ranges or unpinned actions/images/tools                             |
| `pnpm lint:commits`                               | commitlint for the commits since `origin/develop`                                   |
| `pnpm api:openapi` / `pnpm api:openapi:check`     | write the OpenAPI document / fail if it differs from the code (both build first)    |
| `pnpm docs:diagrams` / `pnpm docs:diagrams:check` | render all `.d2` files / fail if an SVG is stale                                    |

If a script does not exist, say so instead of improvising.

## Rules

### 1. Git Flow

- `main`: releases only, every release tagged. `develop`: integration and default branch.
- Work branches: `feature/*`, `release/x.y.z`, `hotfix/x.y.z`.
- Never commit directly to `main` or `develop` (the only exception was the bootstrap commit).
- Every integration is a GitHub PR merged with a **merge commit** (`--no-ff`). Local merges also only with `--no-ff`.
- Forbidden: squash merges, rebase merges, rebasing shared branches, force-push. To update a branch, merge `develop` into it.

### 2. Conventional Commits

- Format `type(scope): subject`; scope is `web`, `api`, `db`, `shared`, `e2e`, `docs`, `ci`, `deps`, `claude`, `tools`, `release` or a feature (e.g. `goals`, `exemption`).
- Every commit has a **body** explaining why and what.
- **Small, focused commits** (owner decision 2026-12-10): one concern per commit – e.g. one service, one page, one migration, the docs of a slice – with its tests and translations. Aim for at most about **400 changed lines**, not counting translation JSON, the lockfile and generated files (OpenAPI, rendered SVGs); a larger commit says in its body why it cannot be split. Each commit is green on its own (rule 6). A pull request may contain many commits; its size is not limited.
- A work branch that has not been pushed may be re-split locally (`git reset --soft develop`, then commit piece by piece); once pushed, history is never rewritten (rule 1).
- Breaking changes: `!` after the type/scope and a `BREAKING CHANGE:` footer.
- Commits written by Claude end with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. The author stays the owner's noreply address (rule 8).
- Enforced by commitlint (body required) in the `commit-msg` hook and in CI.
- On Windows PowerShell 5.1, pass messages with `git commit -F <file>` (write the message to a temporary file outside the repository).

### 3. Approval by the owner

- **Without prior approval** (granted 2026-12-07): commits on work branches (`feature/*`, `release/*`, `hotfix/*`), pushing those branches and opening their pull requests. They still follow rules 2 and 6 and are listed in the report to the owner.
- **Only with the owner's explicit approval:** merges, tags, releases, publishing, and any change to repository settings (`gh repo edit`, `gh api` writes, rulesets, secrets, environments).
- `.claude/settings.json` enforces this with `allow` / `ask` / `deny` rules. Never bypass them (no `git -C … commit`, no wrappers, no aliases).

### 4. Pinned versions everywhere

- npm dependencies: exact versions only – no `^`, `~` or ranges. `.npmrc` has `save-exact=true` and `engine-strict=true`. New releases must be at least 7 days old (`minimumReleaseAge`).
- The lockfile is committed; CI installs with `--frozen-lockfile`.
- `packageManager` pins pnpm; `.nvmrc` and `engines` pin Node; CI reads the Node version from `.nvmrc`.
- GitHub Actions are pinned by commit SHA with the version as a comment; Docker images by digest; D2 by version and checksum.
- Updates only via Dependabot PRs that the owner approves. `pnpm check:pinning` fails in CI if a range appears.

### 5. Semantic Versioning

- The version lives in the root `package.json`. `CHANGELOG.md` follows Keep a Changelog.
- Release: `release/x.y.z` from `develop` → version and CHANGELOG → PR to `main` → tag `vX.Y.Z` → back-merge `main` → `develop` via PR. Hotfix: the same from `main` with `hotfix/x.y.z`.
- Every release has notes for self-hosters: database migrations, new or changed environment variables, breaking changes.

### 6. TDD (red → green → refactor)

- **Backend:** unit tests for the domain logic (amounts in cents, savings rates, tax exemption, permissions); integration tests against a real PostgreSQL (Testcontainers) – **no database mocks**; API tests for every endpoint including error codes and access from another household.
- **Frontend:** component and service tests with the Angular default runner; E2E with Playwright.
- **Every commit is green.** The red phase is not committed: show the failing test run in the report, then commit test and implementation together.

### 7. Pane conformance

- Check every UI change against the brand book and component docs of the **published** Pane package (`node_modules/@manni2805/pane` and the Pane repository docs of that version). State the result in the PR (`pane-conformance` skill).
- If something is missing in Pane, **do not rebuild it silently in FinTrack**: report it to the owner as a Pane candidate. FinTrack's own building blocks (goal card, section header, amount field, household switcher, filter bar) stay here; report them if they are generic.

### 8. Security

FinTrack manages financial data. Target: **OWASP ASVS Level 2**. Security decisions are made by Claude to the best of current knowledge (delegated by the owner on 2026-12-07); each one is recorded in an ADR and named in the PR. Baseline:

- Passwords: Argon2id with a random salt per hash and a pepper from `PEPPER` / `PEPPER_FILE` (never in the database); length 12–128, check against a list of common passwords, no composition rules.
- Sessions: 256-bit random token, stored only as a hash; cookie `__Host-` prefix, `HttpOnly`, `Secure`, `SameSite=Lax`; rotation on sign-in; 14 days idle, 30 days absolute.
- CSRF: synchronizer token plus `Origin` / `Sec-Fetch-Site` check. Rate limiting for sign-in, password reset and invitations.
- Reset and invitation tokens: random, stored as a hash, single use, short-lived, carried in the URL fragment. Links are built from `APP_URL`, never from the Host header.
- **Household isolation:** every query is scoped to a household the user belongs to (central guard, composite foreign keys); another household's data answers 404. Every endpoint has a test for access from another household.
- Strict CSP without `unsafe-inline`, secure headers, input validation by DTO whitelist, CSV formula-injection protection, audit log for security events, no personal data in logs. Containers run as non-root with a read-only filesystem.
- No secrets in the repository. Only `.env.example` is tracked. Never read or print `.env` files or secrets.
- Commits only with the owner's noreply address (set globally – verify, never change).

### 9. Language

- **English** for everything in the repository: branches, commits, tags, PRs, issues, code, comments, tests, docs, CHANGELOG, this file.
- Exception: product texts – German translations, German test data and seeds.
- Talk to the owner in **German**.
- No personal names of people in the repository.

### 10. Documentation

- **arc42 complete** (all 12 chapters) in `docs/architecture/`.
- **ADRs** in MADR format in `docs/adr/`; decisions E1–E6 are the first ADRs.
- **Diátaxis** for users (getting started, sharing a household, tax exemption) and self-hosters (Docker Compose install, configuration incl. SMTP, PostgreSQL backup and restore, update, password reset without mail).
- Reference: screen descriptions in `docs/reference/screens/`, data model and API, OpenAPI generated from NestJS.
- Docs are updated **in the same PR** as the code.

### 11. Diagrams

- All diagrams are D2 files rendered with `--layout=tala` to SVG; the SVG is committed next to the `.d2` file.
- `docs/diagrams/_style.d2` is taken unchanged from the Pane repository (origin documented); every diagram imports it.
- `pnpm docs:diagrams` renders; CI fails if an SVG does not match its source.

## Decisions E1–E6 (confirmed 2026-12-07)

- **E1 Mail:** optional SMTP via environment variables; no own mail server. Without SMTP: invitations by copying the link, password reset by a one-time link created by the instance admin or a CLI command in the `api` container. Mailpit in development. Mail texts in German and English.
- **E2 Tax exemption per person:** €1,000 per person, €2,000 joint for jointly assessed married couples / registered partners (amounts per year in a table). The holder is a person or a couple, not the household; persons need no app account. Visible in a household after `share_exemption`.
- **E3 Theme and accent:** account setting in `user_preferences` (`system` default, `light`, `dark`, plus accent), synced, cached on the device for the first paint.
- **E4 PDF export in the backend:** lightweight library, no headless browser (ADR). CSV and PDF in the user's language. Export is online-only.
- **E5 Session expires during input:** re-login dialog over the form; input kept in memory only (never `localStorage` / IndexedDB); saved again after re-login; discarded if a different user signs in.
- **E6 Sheet B15:** only "Save" (`filled lg block`); closed by X, swipe or tap outside.

Further confirmed decisions:

- **Instance setup:** while no user exists, the start page creates the instance admin (no one-time code; the self-hosting guide says to finish the setup before the instance is reachable by others). Afterwards a registration mode `open` / `invite` / `closed`, stored in the database, initial value from `REGISTRATION_MODE` (default `invite`); admin screens come later.
- **Household permissions:** admin can do everything; members with `can_edit` manage goals, rates, bookings and balances; accounts are changed only by their owner or an admin; a `share_*` flag off hides that area from non-admins.
- **Offline is read-only.** No write queue. The offline cache is per user, cleared on sign-out, session expiry and user change, and kept at most 30 days. Language or theme changed offline stays on the device.
- **Account deletion:** the private household is deleted; bookings in shared households remain as "Deleted user"; the admin role passes to the longest-standing member.

## Working with subagents

The main session orchestrates; subagents implement.

- One pull request = one subagent task, in its own git worktree on its own `feature/*` branch.
- The brief names the goal, the files, the relevant ADRs/decisions and the Definition of Done. Use the `delegate-task` skill.
- A subagent never decides product, security or architecture questions on its own: it reports them back. It never merges, tags, releases or changes repository settings.
- Before a PR goes to the owner, the `pr-reviewer` agent reviews it and the main session checks the diff and CI.

## Definition of Done (every PR)

- [ ] `pnpm lint`, `pnpm test`, `pnpm build` green, plus the checks that exist (pinning, integration, E2E, diagrams, Docker build).
- [ ] Tests were written first for new behaviour; access from another household is tested for every new endpoint.
- [ ] arc42, ADR, Diátaxis and screen descriptions updated.
- [ ] Changed diagrams re-rendered.
- [ ] `CHANGELOG.md` → `Unreleased` updated.
- [ ] UI changes checked against Pane and compared with the screen catalogue; result in the PR.
- [ ] `pr-reviewer` reviewed the branch; findings addressed.
- [ ] Merges, tags, releases and settings were approved by the owner.

## Working style

- Work step by step; after each step report briefly (in German) what is done and what comes next.
- Prefer the project skills in `.claude/skills/` for recurring workflows.
- Never change global Git or system configuration.
