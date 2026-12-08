# Development

How to set up and work on the `fintrack` repository. For the rules of collaboration see [CONTRIBUTING.md](../CONTRIBUTING.md); for the agent working agreement see [CLAUDE.md](../CLAUDE.md).

> **Status:** early setup. The pnpm workspace with `apps/web`, `apps/api`, `packages/shared` and `tools/` exists; `e2e/` and the Compose files are introduced step by step; the CI runs the checks that exist. Anything marked _planned_ does not exist yet; if you need it, say so instead of improvising a replacement.

## Requirements

| Tool                   | Version                          | Source of truth                                         |
| ---------------------- | -------------------------------- | ------------------------------------------------------- |
| Node.js                | 26.13.1 (LTS)                    | `.nvmrc`; `engines.node` in `package.json`              |
| pnpm                   | 12.23.0                          | `packageManager` in `package.json`                      |
| Git                    | current release                  | –                                                       |
| GitHub CLI (`gh`)      | current release                  | –                                                       |
| Docker with Compose v2 | current release                  | development stack and Testcontainers (not needed yet)   |
| D2                     | 0.10.1, downloaded automatically | `tools/d2.lock.json` (version and SHA-256 per platform) |

### Windows (PowerShell, nvm-windows)

Install [nvm-windows](https://github.com/coreybutler/nvm-windows) (nvm4w), then:

```powershell
nvm install 26.13.1
nvm use 26.13.1
npm install -g pnpm@12.23.0
pnpm install --frozen-lockfile
```

- With nvm-windows, global npm packages belong to one Node version: after switching Node, install pnpm again.
- Corepack is not used.
- Install **Docker Desktop** with the WSL 2 backend and keep it running while you work: the development stack (`compose.dev.yaml`) and the integration tests (Testcontainers) need it. Testcontainers finds Docker Desktop on its own; no extra configuration is needed.
- The repository uses LF line endings everywhere (`.gitattributes`); your global `core.autocrlf` setting does not matter for this repository.
- In Windows PowerShell 5.1, pass multi-line commit messages with `git commit -F <file>` and write the file outside the repository.

### Linux

- Use any Node version manager that reads `.nvmrc` (e.g. `nvm install` and `nvm use` in the repository root), then install pnpm with npm as above: `npm install -g pnpm@<version from packageManager>`.
- Install Docker Engine with the Compose plugin, or Docker Desktop. Your user must be able to reach the Docker socket (member of the `docker` group, or rootless Docker with `DOCKER_HOST` set) – Testcontainers uses the same socket.

## Everyday commands

The commands are **introduced step by step** during the initial setup. Until a command exists, its status is _planned_.

| Command                          | Purpose                                                          | Status    |
| -------------------------------- | ---------------------------------------------------------------- | --------- |
| `pnpm install --frozen-lockfile` | install exactly the locked dependencies                          | available |
| `pnpm lint` / `pnpm format`      | ESLint and Prettier check / Prettier write                       | available |
| `pnpm test`                      | unit tests of all packages and of `tools/`                       | available |
| `pnpm test:integration`          | API integration tests against a real PostgreSQL (Testcontainers) | planned   |
| `pnpm test:e2e`                  | Playwright end-to-end tests (one project per language)           | planned   |
| `pnpm build`                     | build all packages                                               | available |
| `pnpm check:pinning`             | fail on version ranges or unpinned actions, images and tools     | available |
| `pnpm docs:diagrams`             | render all `.d2` files to SVG with D2 and TALA                   | available |
| `pnpm docs:diagrams:check`       | fail if a committed SVG differs from its source                  | available |
| `pnpm lint:commits`              | commitlint for the commits since `origin/develop`                | available |

Run a script of one package with `pnpm --filter ./apps/api <script>` (or `./apps/web`, `./packages/shared`, `./e2e`). Every package has `build` and `test`; `apps/web` also has `start` (`ng serve`, <http://localhost:4200>) and `apps/api` has `start` (`node dist/main.js` after `build`; port from `PORT`, default 3000; every route below `/api`).

`pnpm build` builds `packages/shared` first, because `apps/api` and `apps/web` use its compiled output in `packages/shared/dist`. `pnpm docs:diagrams` downloads D2 only when `docs/diagrams/` contains `.d2` files.

## Workspace layout

| Path               | Content                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `apps/web/`        | Angular 22 PWA: features per folder, FinTrack building blocks, Transloco files (`de`, `en`) |
| `apps/api/`        | NestJS 12 API with TypeORM: modules per feature, migrations, seeds, CLI commands            |
| `packages/shared/` | API types, error codes and enums shared by web and api                                      |
| `e2e/`             | Playwright tests, one project per language                                                  |
| `tools/`           | cross-platform Node scripts (pinning check, D2, release checks)                             |
| `docs/`            | Diátaxis docs, arc42 architecture, ADRs, reference, diagrams                                |

## Local development stack (planned)

- `compose.dev.yaml` starts PostgreSQL and Mailpit (SMTP on port 1025, web UI on port 8025) for development; the API and the web app run on the host with hot reload.
- Configuration comes from environment variables. Copy `.env.example` to `.env` and fill in local values. `.env` is ignored by Git and is never committed, read by tools or printed.
- The database schema is created only by migrations (`synchronize` is never used). Seeds contain invented German and English sample data.

## Tests

- **Unit tests** (`pnpm test`): Vitest everywhere – through the Angular builder `@angular/build:unit-test` (jsdom) for `apps/web`; with `unplugin-swc` for `apps/api`, because Vite's default esbuild transform cannot emit the decorator metadata that Nest's dependency injection needs; plain Vitest for `packages/shared` and `tools/`.
- **Integration tests** (`pnpm test:integration`): the API against a real PostgreSQL started by Testcontainers, with the same image digest as in Compose. Docker must be running. There are no database mocks.
- **End-to-end tests** (`pnpm test:e2e`): Playwright against the running stack, in German and English.
- New behaviour is written test-first; the failing run is shown in the report, not committed.

## Dependencies and pinning

- Add dependencies **without** a range on the command line: `pnpm add <name>` in the package (`pnpm --filter ./apps/api add <name>`). With `save-exact=true` pnpm saves the exact version.
- `minimumReleaseAge` in `pnpm-workspace.yaml` makes pnpm ignore versions younger than 7 days. The only exception (`minimumReleaseAgeExclude`) is Pane (`@manni2805/pane`): the owner's own package, published with 2FA, so FinTrack can take a new Pane release immediately. Its version is still pinned exactly.
- Internal packages are referenced with `workspace:*` (e.g. `"@fintrack/shared": "workspace:*"`) – the only range `pnpm check:pinning` accepts.
- Install scripts of dependencies are disabled; `allowBuilds` in `pnpm-workspace.yaml` names every package that has one (all `false` so far).
- Force a fixed version of a transitive dependency with `overrides` in `pnpm-workspace.yaml`: exact version, limited to the affected parent or version, with the advisory as a comment.
- Docker images are pinned by digest (`postgres:<version>@sha256:…`) in Dockerfiles, Compose files, CI and Testcontainers code – the same digest everywhere. GitHub Actions are pinned by commit SHA with the version as a comment.
- Updates come only through Dependabot PRs approved by the owner. Run `pnpm check:pinning` before committing dependency changes.

## Git hooks

`pnpm install` installs the hooks of [lefthook](https://lefthook.dev) (`lefthook.yml`):

- `pre-commit`: `tools/protect-branches.mjs` rejects commits on `main` and `develop`; Prettier and ESLint check the staged files.
- `commit-msg`: commitlint (`commitlint.config.mjs`) – Conventional Commits with a body. The branch check runs here as well, because lefthook skips `pre-commit` when nothing is staged.

Never skip the hooks (`--no-verify`); fix the finding instead.

## Continuous integration

GitHub Actions (`.github/workflows/ci.yml`) run on every pull request into `develop` and `main` and on every push to both. Every job runs on Linux (`ubuntu-24.04`) and uses the composite action `.github/actions/setup`: Node.js from `.nvmrc`, pnpm installed globally with npm in the exact `packageManager` version (no corepack), a cached pnpm store and `pnpm install --frozen-lockfile`.

| Job (status check)    | Runs                                                                             |
| --------------------- | -------------------------------------------------------------------------------- |
| `Pinning check`       | `node tools/check-pinning.mjs` (Node built-ins only, no install)                 |
| `Lint`                | `pnpm lint`                                                                      |
| `Commit messages`     | commitlint for every commit of the pull request (base..head); pull requests only |
| `Unit tests`          | `pnpm test` (all packages and `tools/`)                                          |
| `Build`               | `pnpm build`                                                                     |
| `Diagrams up to date` | `pnpm docs:diagrams:check`; passes while `docs/diagrams/` has no `.d2` files     |

The job names are the required status checks of the branch ruleset; rename a job only together with the ruleset.

- The workflow token is read-only (`contents: read`), the checkout keeps no credentials, every job has a timeout, and `pull_request_target` is never used. A new push to a pull request cancels its running checks; pushes to `develop` and `main` are never cancelled.
- Every action is pinned by commit SHA with the version as a comment; `pnpm check:pinning` also checks `.github/actions/`.
- **Planned:** integration tests against PostgreSQL (Testcontainers), Playwright E2E tests and the Docker image build join the CI with the PRs that introduce them. CodeQL is a repository setting decided later.

### Dependabot

`.github/dependabot.yml` opens weekly update PRs into `develop` for npm (the whole pnpm workspace from the root) and for GitHub Actions (workflows and `.github/actions/*`). A cooldown of 7 days matches `minimumReleaseAge`; Pane is exempt, as in `pnpm-workspace.yaml`. Versions stay exact (`versioning-strategy: increase`). Related packages are grouped (Angular, NestJS, lint, test, Git hooks, all actions). Commit messages start with `build(deps):` or `ci(deps):`; commitlint skips a Dependabot commit (its body has long link lines) only when the header matches `^(build|ci)\(deps(-dev)?\): bump ` and the last line is exactly `Signed-off-by: dependabot[bot] <support@github.com>` (`tools/commitlint-ignore.mjs`). The owner approves every update PR. Docker images join Dependabot once a Dockerfile or Compose file exists.

## Scripts must be cross-platform

Development happens on Windows and CI runs on Linux. Scripts in `package.json` call Node scripts in `tools/` – no bash-only syntax (`rm -rf`, `&&` chains with POSIX tools, `$VAR`).

## Working with Claude Code

The repository ships shared Claude Code configuration in `.claude/`:

| Path                            | Content                                                                                                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CLAUDE.md`                     | project context, rules 1–11, decisions, working with subagents, Definition of Done                                                                                                    |
| `.claude/settings.json`         | permission rules: checks, commits and pushes of work branches allowed; merges, tags, releases and settings ask; destructive commands denied                                           |
| `.claude/hooks/format.mjs`      | formats every file Claude edits with Prettier (`.prettierignore` applies; `CLAUDE.md` is excluded)                                                                                    |
| `.claude/skills/`               | `prepare-commit`, `feature-pr`, `release-start`, `release-finish`, `hotfix`, `check-pinning`, `pane-conformance`, `new-feature-tdd`, `new-migration`, `new-endpoint`, `delegate-task` |
| `.claude/agents/pr-reviewer.md` | read-only reviewer run before every PR                                                                                                                                                |

Personal settings go into `.claude/settings.local.json`, which is ignored by Git.
