# Contributing to FinTrack

Thank you for helping with FinTrack, a self-hostable app for saving and the first app of a collection of everyday apps built on the [Pane](https://github.com/manni2805/pane) design system. This guide explains how work flows in this repository. The detailed setup is in [docs/development.md](docs/development.md).

> **Status:** early setup. The workspace, the scripts and the CI are introduced step by step; where something below does not exist yet, it is marked as planned.

Everyone who takes part follows the [code of conduct](CODE_OF_CONDUCT.md). Questions and where to ask them: [SUPPORT.md](SUPPORT.md).

Everything in this repository is written in **English** – code, comments, commit messages, branch names, PRs, issues and docs. The only exceptions are product texts: German translations, German test data and seeds. Do not put personal names into the repository.

## Setup

1. Install the Node.js version from [`.nvmrc`](.nvmrc) (with nvm-windows: `nvm install <version>` and `nvm use <version>`).
2. Install pnpm globally with npm in the exact version from `packageManager` in `package.json`: `npm install -g pnpm@<version>`. Corepack is not used.
3. Install Docker Desktop (or Docker Engine on Linux) – the development stack and the integration tests need it.
4. `pnpm install --frozen-lockfile`

Details, the Windows notes and every command: [docs/development.md](docs/development.md).

## Git Flow

| Branch                 | Purpose                                                             |
| ---------------------- | ------------------------------------------------------------------- |
| `main`                 | releases only; every release is tagged `vX.Y.Z`                     |
| `develop`              | integration; default branch                                         |
| `feature/<short-name>` | new work, branched from `develop`, e.g. `feature/savings-goal-list` |
| `release/x.y.z`        | release preparation, from `develop`                                 |
| `hotfix/x.y.z`         | urgent fixes of a release, from `main`                              |

- Never commit directly to `main` or `develop`.
- Every change reaches `develop` and `main` through a pull request merged with a **merge commit**. Squash and rebase merges are not allowed, nobody rebases or force-pushes shared branches. To update a branch, merge `develop` into it.

## Commits

We use [Conventional Commits](https://www.conventionalcommits.org/). Every commit needs a **body** that explains why and what:

```
feat(goals): add savings goal list

The goals screen (docs/reference/screens/) lists the savings goals of
the selected household with their progress. Members of other
households must not see them.

Adds the list endpoint with tests for access from another household,
and the list screen with German and English texts.
```

- `scope` is the area (`web`, `api`, `db`, `shared`, `e2e`, `docs`, `ci`, `deps`) or a feature (`goals`, `exemption`, `households`, …).
- Breaking changes get `!` after the scope and a `BREAKING CHANGE:` footer. For FinTrack, removed or renamed API endpoints, fields or error codes, migrations that need a manual step, and removed, renamed or newly required environment variables are breaking.
- commitlint checks every message in a Git hook and, for every commit of a pull request, in CI.
- Keep commits **small and focused**: one concern per commit (one service, one page, one migration, the docs of a feature) with its tests and translations, about 400 changed lines at most – translation files, the lockfile and generated files do not count. Every commit is green on its own. A pull request may consist of many such commits.

## Pull requests

- Target `develop` (releases and hotfixes target `main`).
- Fill in the checklist of the [pull request template](.github/pull_request_template.md) (Definition of Done): tests written first, access from another household tested for every endpoint, Pane conformance, docs, diagrams, changelog incl. notes for self-hosters, breaking changes, pinned versions, security decisions with their ADR.
- CI must be green.
- The code owners ([`.github/CODEOWNERS`](.github/CODEOWNERS)) are requested for review automatically. The branch rules are documented in [docs/github-settings.md](docs/github-settings.md).

## Tests (TDD)

New behaviour is written **test-first** (red → green → refactor):

- **API:** unit tests for the domain logic (amounts in integer cents, savings rates, tax exemption, permissions); integration tests against a real PostgreSQL started by Testcontainers – no database mocks; API tests for every endpoint, including validation errors, unauthenticated access and **access from another household**, which must answer 404.
- **Web:** component and service tests with the Angular default runner (Vitest); German and English texts and formats.
- **End to end:** Playwright, one project per language.
- Every commit is green: run `pnpm lint`, `pnpm test` and `pnpm build` (and `pnpm test:integration` for API changes) before committing.

## Security

FinTrack manages financial data and aims at OWASP ASVS Level 2. The baseline is in [CLAUDE.md](CLAUDE.md) (rule 8): household isolation, hashed passwords and tokens, CSRF protection, a strict CSP, no personal data in logs, no secrets in the repository (only `.env.example` is tracked). Every security decision is recorded in an ADR.

Do not report vulnerabilities in public issues: follow the [security policy](SECURITY.md) and report them privately. Issues, pull requests, screenshots and logs must never contain real financial or personal data.

## Design system

The user interface uses the published `@manni2805/pane` package, pinned exactly. Its brand book and component docs are binding. If something is missing in Pane, it is not rebuilt in FinTrack: it is proposed to the Pane repository instead.

Bank logos never go into this repository – each has its own license and is a trademark.

## Documentation

Docs are updated **in the same pull request** as the code:

- user and self-hoster docs after Diátaxis: tutorials, how-to guides, reference, explanation;
- architecture after arc42 in `docs/architecture/`;
- every non-obvious decision as an ADR in `docs/adr/` (MADR);
- screen descriptions, data model and API in `docs/reference/`;
- `CHANGELOG.md` → `Unreleased`, with notes for self-hosters for database migrations, environment variables and breaking changes.

## Diagrams

Diagrams are D2 files that import the shared `_style.d2` from Pane, rendered with the TALA layout engine. Run `pnpm docs:diagrams` (planned) and commit the SVG next to the source; CI fails if they differ.

## Releases

Releases follow Git Flow and Semantic Versioning:

1. branch `release/x.y.z` from `develop`;
2. bump the version in the root `package.json` and move the `Unreleased` changelog entries into the release section, starting with the notes for self-hosters;
3. pull request into `main`;
4. tag `vX.Y.Z` on `main` and publish the GitHub release; the release workflow (planned) builds the Docker images;
5. back-merge `main` into `develop` through a pull request.

Hotfixes work the same way from `main` with `hotfix/x.y.z`.

## License of contributions

FinTrack is licensed under the GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`). By contributing you agree that your contribution is licensed under the same license (inbound = outbound). There is no contributor license agreement.

## Working with Claude Code

Most code in this repository is written by Claude Code and reviewed by the owner. The working agreement is [CLAUDE.md](CLAUDE.md); the shared skills and the reviewer agent are in `.claude/` (see [docs/development.md](docs/development.md#working-with-claude-code)).
