# Changelog

All notable changes to FinTrack are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Entries are derived from the Conventional Commits on `develop`.

Every release section starts with **Notes for self-hosters**: database migrations, new or changed environment variables and breaking changes (each "none" if there are none). Pull requests that add a migration, change the configuration or break something add their note to `Unreleased` right away.

## [Unreleased]

### Added

- Repository bootstrap: Apache-2.0 license, NOTICE, line ending and editor settings, pinned Node.js version.
- Claude Code setup: `CLAUDE.md` working agreement, permission rules and format hook, project skills (`prepare-commit`, `feature-pr`, `release-start`, `release-finish`, `hotfix`, `check-pinning`, `pane-conformance`, `new-feature-tdd`, `new-migration`, `new-endpoint`, `delegate-task`) and a read-only PR reviewer agent.
- Contributing guide, development documentation for Windows and Linux, and this changelog.
- pnpm workspace (`apps/*`, `packages/*`) with exact versions, a 7-day minimum release age, disabled install scripts, ESLint, Prettier and a shared strict TypeScript configuration; scripts `lint`, `format`, `test`, `build`, `check:pinning`, `docs:diagrams`, `docs:diagrams:check` and `lint:commits`.
- Git hooks with lefthook: commitlint (Conventional Commits with a body), Prettier and ESLint on staged files, and a branch guard that rejects commits on `main` and `develop`.
- Pinning check for every `package.json` (`workspace:*` for internal packages), `packageManager`, `engines` against `.nvmrc`, GitHub Actions, Dockerfiles, Compose files and the D2 lock file; checksum-verified D2 download and diagram rendering.
- `packages/shared` (`@fintrack/shared`) with the first API error codes and the health response type.
- `apps/api`: NestJS 12 API with the global prefix `/api` and `GET /api/health`.
- `apps/web`: Angular 22 PWA shell with Pane 0.1.0, Transloco (German and English, starting in the device language) and a service worker in production builds.
- Community and GitHub files: code of conduct (Contributor Covenant 3.0), security policy with private vulnerability reporting, support page, code owners, pull request template with the Definition of Done, issue forms for bugs, feature requests and questions or private contact requests that ask reporters to remove real financial and personal data, and `docs/github-settings.md` with the repository settings and the branch ruleset.
- GitHub Actions CI for pull requests into and pushes to `develop` and `main`: pinning check, lint, commit messages, unit tests, build and diagrams, with a read-only token and actions pinned by commit SHA; shared setup action (Node from `.nvmrc`, pnpm from `packageManager`, cached store, frozen lockfile).
- Dependabot: weekly grouped updates for npm and GitHub Actions into `develop`, with a 7-day cooldown and exact versions.
- Architecture decision records 0001–0017 (`docs/adr/`): decisions E1–E6, stack and monorepo, Vitest with SWC for the API, AGPL license, instance setup and registration mode, household permissions and isolation, passwords and sessions (ASVS L2), CSP and security headers, read-only offline, the public health endpoint, API conventions, and the PDF library (proposed).
- Complete arc42 architecture documentation (`docs/architecture/`) with D2 diagrams for context, building blocks, deployment and three runtime scenarios (sign-in, re-login during input, offline read).
- Specification in `docs/reference/`: screen descriptions (imported from the groundwork, corrected for Pane 0.1.0, export online-only, tax exemption per person marked as a proposal), new pages for instance setup, accepting an invitation and the re-login dialog; data model with entity relationship diagram; REST API; i18n.
- Diátaxis skeleton (`docs/tutorials/`, `docs/how-to/`, `docs/reference/`, `docs/explanation/`) with the planned pages, and a documentation index in `docs/README.md`.

### Changed

- commitlint skips only real Dependabot commits (a `build|ci(deps)` bump header and the Dependabot sign-off as the last line) instead of every message that contains the sign-off.
- License: FinTrack is licensed under the GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`) instead of Apache-2.0, before any release. Anyone who runs a modified version for others over a network must offer them its source code.
- Repository protection: the six CI checks are required before merging into `main` and `develop`, and GitHub only runs actions pinned by full commit SHA. The ruleset is kept in `docs/github-ruleset.json`. CodeQL code scanning (default setup) analyses every pull request, every push to `main` and `develop`, and the repository weekly.
- Diagrams are rendered with the font built into D2 instead of Geist: the published Pane package ships Geist only as a variable WOFF2 font, D2 embeds only TTF files, and no font files are committed (`docs/architecture/08-concepts.md`).

[Unreleased]: https://github.com/manni2805/fintrack/commits/develop
