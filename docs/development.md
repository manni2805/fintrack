# Development

How to set up and work on the `fintrack` repository. For the rules of collaboration see [CONTRIBUTING.md](../CONTRIBUTING.md); for the agent working agreement see [CLAUDE.md](../CLAUDE.md).

## Requirements

| Tool                   | Version                          | Source of truth                                         |
| ---------------------- | -------------------------------- | ------------------------------------------------------- |
| Node.js                | 26.15.0 (LTS)                    | `.nvmrc`; `engines.node` in `package.json`              |
| pnpm                   | 12.23.0                          | `packageManager` in `package.json`                      |
| Git                    | current release                  | –                                                       |
| GitHub CLI (`gh`)      | current release                  | –                                                       |
| Docker with Compose v2 | current release                  | development stack, integration and end-to-end tests     |
| D2                     | 0.10.1, downloaded automatically | `tools/d2.lock.json` (version and SHA-256 per platform) |

### Windows (PowerShell, nvm-windows)

Install [nvm-windows](https://github.com/coreybutler/nvm-windows) (nvm4w), then:

```powershell
nvm install 26.15.0
nvm use 26.15.0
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

| Command                          | Purpose                                                               |
| -------------------------------- | --------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | install exactly the locked dependencies                               |
| `pnpm lint` / `pnpm format`      | ESLint and Prettier check / Prettier write                            |
| `pnpm test`                      | unit tests of all packages and of `tools/`                            |
| `pnpm test:integration`          | API integration tests against PostgreSQL and Mailpit (Testcontainers) |
| `pnpm test:db:start`             | start one PostgreSQL server that all integration test runs share      |
| `pnpm test:db:status`            | show where it listens and how many test databases it has              |
| `pnpm test:db:stop`              | remove it with everything in it                                       |
| `pnpm test:e2e`                  | Playwright end-to-end tests against the production images (Docker)    |
| `pnpm build`                     | build all packages                                                    |
| `pnpm check:pinning`             | fail on version ranges or unpinned actions, images and tools          |
| `pnpm docs:diagrams`             | render all `.d2` files to SVG with D2 and TALA                        |
| `pnpm docs:diagrams:check`       | fail if a committed SVG differs from its source                       |
| `pnpm lint:commits`              | commitlint for the commits since `origin/develop`                     |
| `pnpm api:openapi`               | write `docs/reference/api/openapi.json` from the Nest controllers     |
| `pnpm api:openapi:check`         | fail if the committed OpenAPI document differs from the code          |

Run a script of one package with `pnpm --filter ./apps/api <script>` (or `./apps/web`, `./packages/shared`, `./e2e`). Every package has `build` and `test` (in `e2e`, `build` only checks the types and `test` is `pnpm test:e2e`; `pnpm test` leaves it out); `apps/web` also has `start` (`ng serve`, <http://localhost:4200>) and `apps/api` has `start` (`node dist/main.js` after `build`; port from `PORT`, default 3000; every route below `/api`).

`pnpm build` builds `packages/shared` first, because `apps/api` and `apps/web` use its compiled output in `packages/shared/dist`. The web build warns from 520 kB of initial JavaScript and CSS on and fails from 1 MB (`apps/web/angular.json`): most of the 486 kB (118 kB transferred, December 2026) is Angular, RxJS, Transloco and the CSS of Pane, about 35 kB is our own code. New pages are lazy routes, so they do not count. `pnpm docs:diagrams` downloads D2 only when `docs/diagrams/` contains `.d2` files.

## Workspace layout

| Path               | Content                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `apps/web/`        | Angular 22 PWA: features per folder, FinTrack building blocks, Transloco files (`de`, `en`) |
| `apps/api/`        | NestJS 12 API with TypeORM: modules per feature, migrations, CLI commands                   |
| `packages/shared/` | API types, error codes and enums shared by web and api                                      |
| `e2e/`             | Playwright tests, projects for desktop and phone in each language                           |
| `tools/`           | cross-platform Node scripts (pinning check, D2, E2E runner, hooks)                          |
| `docs/`            | Diátaxis docs, arc42 architecture, ADRs, reference, diagrams                                |

## Local development stack

`compose.dev.yaml` starts PostgreSQL and Mailpit for development; the API and the web app run on the host with hot reload. Both containers listen on `127.0.0.1` only.

```powershell
docker compose -f compose.dev.yaml up -d     # PostgreSQL 127.0.0.1:5432, Mailpit SMTP 1025, UI http://localhost:8025
pnpm --filter ./apps/api run migration:run    # apply the migrations
pnpm --filter ./apps/api run build; pnpm --filter ./apps/api start
pnpm --filter ./apps/web start                # http://localhost:4200; /api is proxied to port 3000
docker compose -f compose.dev.yaml down       # stop; add -v to delete the database volume
```

- The API reads its configuration from environment variables ([configuration reference](reference/configuration.md)). The scripts of `apps/api` load `.env` from the repository root if it exists (`node --env-file-if-exists`). Copy `.env.example` to `.env` and set development values: `APP_URL=http://localhost:4200`, `DATABASE_HOST=localhost`, `DATABASE_PASSWORD=fintrack-dev` (the default of `compose.dev.yaml`, development only), a `PEPPER` of at least 32 random characters, and for Mailpit `SMTP_HOST=localhost`, `SMTP_PORT=1025`, `SMTP_TLS_MODE=none`, `SMTP_FROM=FinTrack <fintrack@localhost>`. `.env` is ignored by Git and is never committed, read by tools or printed.
- The API refuses to start with an invalid configuration (it lists every problem by name, never a value) while migrations are pending, and on a database with migrations it does not know, e.g. from another branch.
- There are no seeds with sample data yet.

### Database migrations

The schema is created only by TypeORM migrations in `apps/api/src/database/migrations/` (`synchronize` is never used). Tables and columns are `snake_case`; applied migrations are recorded in `typeorm_migrations`.

| Script (`pnpm --filter ./apps/api run …`)           | Purpose                                                           |
| --------------------------------------------------- | ----------------------------------------------------------------- |
| `migration:run`                                     | apply all pending migrations                                      |
| `migration:revert`                                  | revert the last applied migration                                 |
| `migration:show`                                    | list the migrations; exit code 1 if some are pending or unknown   |
| `migration:generate src/database/migrations/<Name>` | generate a migration from entity changes against the dev database |
| `migration:create src/database/migrations/<Name>`   | create an empty migration                                         |

Register every new migration in `apps/api/src/database/migrations/index.ts` and every entity in `entities.ts`; the lists are explicit, so the build needs no globs. Every migration has a working `down()`: the integration tests run all migrations up, down to an empty schema and up again. In production the `migrate` service of `compose.yaml` applies them before the API starts ([ADR 0022](adr/0022-container-images-and-migrations.md)).

### OpenAPI

`docs/reference/api/openapi.json` is generated from the Nest controllers and DTOs (`@nestjs/swagger` in Nest's preview mode: no server, no database). After changing an endpoint, run `pnpm api:openapi` and commit the result; `pnpm api:openapi:check` (CI job `Build`) fails on drift. The document carries the version of the root `package.json`, so release PRs regenerate it.

### Container images

`docker build -f apps/api/Dockerfile .` and `docker build -f apps/web/Dockerfile .` build the images from the repository root; `node tools/check-web-proxy.mjs <web image>` checks the web image against a stub API: client address handling, `TRUSTED_PROXIES` validation, security headers, nginx's own errors and runtime resolution of `api`. To try the full stack, follow the [install guide](how-to/self-hosting/install.md) with throwaway secrets in a folder outside the repository.

## Tests

- **Unit tests** (`pnpm test`): Vitest everywhere – through the Angular builder `@angular/build:unit-test` (jsdom) for `apps/web`; with `unplugin-swc` for `apps/api`, because Vite's default esbuild transform cannot emit the decorator metadata that Nest's dependency injection needs; plain Vitest for `packages/shared` and `tools/`.
- **Integration tests** (`pnpm test:integration`, `apps/api/test/integration/`): the API against a real PostgreSQL started by Testcontainers, with the image digest read from `compose.dev.yaml`; one container per run, one database per test file. Docker must be running. There are no database mocks. A Mailpit container (digest from `compose.dev.yaml` too) runs next to it: mail tests point the API at it with `mailpitSmtp()` and read the mails through the Mailpit API (`test/integration/mailpit.ts`); every test uses its own `example.test` addresses.
- **End-to-end tests** (`pnpm test:e2e`, `e2e/`): Playwright against the production images, see [below](#end-to-end-tests).
- New behaviour is written test-first; the failing run is shown in the report, not committed.

### Web specs on a busy computer

The spec files of one worker share the page and the TestBed. `apps/web/src/test-setup.ts` resets both after every test, also after a failed one, so a failure stays the only one. The rest is up to the spec:

- **Pages are lazy.** The first test that opens a page would load its files within its own time limit. Name the pages in the `describe`: `loadPages(routes, 'profile', 'admin/users')` (`src/testing/load-pages.ts`) loads them before the first test.
- **A button that waits longer than 300 ms shows its loading state** and stays disabled for at least another 500 ms. A test that clicks it again or expects the focus on it calls `withoutLoadingStates()` (`src/testing/loading-states.ts`), but not a test of the loading state itself.
- **Wait for a result, not for a time:** `await vi.waitFor(() => expect(…))`. A longer time limit is the last resort and says why.

### Shared PostgreSQL server for the integration tests

Every run of `pnpm test:integration` starts its own PostgreSQL container. If you test several worktrees at the same time, start one server for all of them with `pnpm test:db:start`. Every run in every worktree then finds it by the name of its container (`fintrack-test-postgres`) and says that it uses it; there is nothing to configure. The databases and roles of a run carry the id of the run, and the run removes only its own at the end. Mailpit still runs once per run.

- The server runs the image of `compose.dev.yaml`. A worktree that pins another image starts its own container and says so.
- It listens on `127.0.0.1` on a port that Docker chooses, so it never collides with the development stack. It is never the development database.
- A run that was killed leaves its databases behind. `pnpm test:db:status` shows how many there are, and `pnpm test:db:stop` removes them with the server. Stop it only while no run uses it.

### End-to-end tests

`pnpm test:e2e` needs only Docker. `tools/e2e.mjs` builds both images as `fintrack-api:e2e` and `fintrack-web:e2e`, starts `compose.yaml` with `e2e/compose.e2e.yaml` as the Compose project `fintrack-e2e` on free ports, runs Playwright and removes containers, volume, networks and secrets again, also after a failure or Ctrl+C. The images stay for the next run. It never touches `fintrack-dev`, a FinTrack installed on the same machine or a `.env` file.

```powershell
pnpm test:e2e                                # everything; the first run downloads the browser (about 130 MB)
pnpm test:e2e --no-build                     # images of the last run: only while nothing in apps/ or packages/ changed
pnpm test:e2e --no-build --project=phone-de savings    # other arguments go to Playwright: one project, one file
```

- **Four projects:** `desktop-de`, `desktop-en`, `phone-de` and `phone-en` (390 px), all in Chromium. The project `setup` runs first and creates the instance admin through the setup page.
- **TLS:** a small proxy in the script stands for the reverse proxy of a self-hoster, with a certificate made for the run. So cookies, CSP and the service worker are the real ones. Every browser context has a client address of its own in `X-Forwarded-For`; the rate limits stay on.
- **Data:** each worker has two users, `owner` and `guest`, made through household invitations and signed in once. Every test gets a new, empty household and fills it through the API (`api` fixture), so the order does not matter. Import `test` from `e2e/support/fixtures.ts`.
- **Texts** come from the translation files: `t('goal.create')`. Find elements by role and accessible name, never by a CSS class; no fixed waits, no retries.
- **Every page fails its test** on a console error, an uncaught exception or a CSP violation. A test that provokes an error allows exactly that one with `problems.allow(/…/)`.
- **Installed app** (`app.spec.ts`): whether a browser can install FinTrack is checked with the Chrome of the computer, because Playwright's headless shell finds no fault with any page. The test is skipped where Chrome is missing, but not in CI, whose runner brings it. Its version is therefore not pinned. A browser context that sends `X-E2E-New-Version` gets a new version of the app from the proxy.
- **Secrets:** the passwords are random per run and exist only in a temporary folder. There are no traces, videos or HTML reports, because they record what was typed. After a failure `e2e/test-results/` has screenshots, page snapshots and the logs of Playwright and the containers, with secrets, cookies and tokens removed.
- If a run was killed, the next one stops and names the command that removes what is left.

## Dependencies and pinning

- Add dependencies **without** a range on the command line: `pnpm add <name>` in the package (`pnpm --filter ./apps/api add <name>`). With `save-exact=true` pnpm saves the exact version.
- `minimumReleaseAge` in `pnpm-workspace.yaml` makes pnpm ignore versions younger than 7 days. The only exception (`minimumReleaseAgeExclude`) is Pane (`@manni2805/pane`): the owner's own package, published with 2FA, so FinTrack can take a new Pane release immediately. Its version is still pinned exactly.
- Internal packages are referenced with `workspace:*` (e.g. `"@fintrack/shared": "workspace:*"`) – the only range `pnpm check:pinning` accepts.
- Install scripts of dependencies are disabled; `allowBuilds` in `pnpm-workspace.yaml` names every package that has one (all `false` so far).
- Force a fixed version of a transitive dependency with `overrides` in `pnpm-workspace.yaml`: exact version, limited to the affected parent or version, with the advisory as a comment.
- The browser of the end-to-end tests belongs to the pinned version of `@playwright/test`, which downloads exactly that build.
- Docker images are pinned by digest (`postgres:<version>@sha256:…`) in Dockerfiles, Compose files, CI and Testcontainers code – the same digest everywhere. GitHub Actions are pinned by commit SHA with the version as a comment.
- Updates come only through Dependabot PRs approved by the owner. Run `pnpm check:pinning` before committing dependency changes.

## Git hooks

`pnpm install` installs the hooks of [lefthook](https://lefthook.dev) (`lefthook.yml`):

- `pre-commit`: `tools/protect-branches.mjs` rejects commits on `main` and `develop`; Prettier and ESLint check the staged files.
- `commit-msg`: commitlint (`commitlint.config.mjs`) – Conventional Commits with a body. The branch check runs here as well, because lefthook skips `pre-commit` when nothing is staged.

Never skip the hooks (`--no-verify`); fix the finding instead.

## Continuous integration

GitHub Actions (`.github/workflows/ci.yml`) run on every pull request into `develop` and `main` and on every push to both. Every job runs on Linux (`ubuntu-24.04`) and uses the composite action `.github/actions/setup`: Node.js from `.nvmrc`, pnpm installed globally with npm in the exact `packageManager` version (no corepack), a cached pnpm store and `pnpm install --frozen-lockfile`.

| Job (status check)    | Runs                                                                                           |
| --------------------- | ---------------------------------------------------------------------------------------------- |
| `Pinning check`       | `node tools/check-pinning.mjs` (Node built-ins only, no install)                               |
| `Lint`                | `pnpm lint`                                                                                    |
| `Commit messages`     | commitlint for every commit of the pull request (base..head); pull requests only               |
| `Unit tests`          | `pnpm test` (all packages and `tools/`)                                                        |
| `Build`               | `pnpm build`, `pnpm api:openapi:check`                                                         |
| `Diagrams up to date` | `pnpm docs:diagrams:check`; passes while `docs/diagrams/` has no `.d2` files                   |
| `Integration tests`   | `pnpm test:integration` (Testcontainers on the runner's Docker)                                |
| `Docker build`        | both Compose files validated, both images built, `tools/check-web-proxy.mjs` (no pnpm install) |
| `End-to-end tests`    | `pnpm test:e2e`; after a failure the artifact `e2e-results` for 7 days                         |

The job names are the required status checks of the branch ruleset (all but `End-to-end tests`); rename a job only together with the ruleset.

- The workflow token is read-only (`contents: read`), the checkout keeps no credentials, every job has a timeout, and `pull_request_target` is never used. A new push to a pull request cancels its running checks; pushes to `develop` and `main` are never cancelled.
- Every action is pinned by commit SHA with the version as a comment; `pnpm check:pinning` also checks `.github/actions/`.
- `End-to-end tests` is not a required check yet; adding it to the ruleset is a repository setting for the owner ([steps](github-settings.md#required-status-checks)).

### Dependabot

`.github/dependabot.yml` opens weekly update PRs into `develop` for npm (the whole pnpm workspace from the root) and for GitHub Actions (workflows and `.github/actions/*`). A cooldown of 7 days matches `minimumReleaseAge`; Pane is exempt, as in `pnpm-workspace.yaml`. Versions stay exact (`versioning-strategy: increase`). Related packages are grouped (Angular, NestJS, lint, test, Git hooks, all actions). Commit messages start with `build(deps):` or `ci(deps):`; commitlint skips a Dependabot commit (its body has long link lines) only when the header matches `^(build|ci)\(deps(-dev)?\): [Bb]ump ` ("bump", or "Bump" for grouped updates across directories) and the last line is exactly `Signed-off-by: dependabot[bot] <support@github.com>` (`tools/commitlint-ignore.mjs`). The owner approves every update PR. Two more entries update Docker images: `docker` for the base images of `apps/api/Dockerfile` and `apps/web/Dockerfile`, `docker-compose` for the images in `compose.yaml` and `compose.dev.yaml`. A new Node major also needs `.nvmrc` and `engines`; a PostgreSQL major needs a dump and restore and notes for self-hosters.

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
