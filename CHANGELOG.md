# Changelog

All notable changes to FinTrack are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Entries are derived from the Conventional Commits on `develop`.

Every release section starts with **Notes for self-hosters**: database migrations, new or changed environment variables and breaking changes (each "none" if there are none). Pull requests that add a migration, change the configuration or break something add their note to `Unreleased` right away.

## [Unreleased]

### Added

- Repository bootstrap: Apache-2.0 license, NOTICE, line ending and editor settings, pinned Node.js version.
- Claude Code setup: `CLAUDE.md` working agreement, permission rules and format hook, project skills (`prepare-commit`, `feature-pr`, `release-start`, `release-finish`, `hotfix`, `check-pinning`, `pane-conformance`, `new-feature-tdd`, `new-migration`, `new-endpoint`, `delegate-task`) and a read-only PR reviewer agent.
- Contributing guide, development documentation for Windows and Linux, and this changelog.

[Unreleased]: https://github.com/manni2805/fintrack/commits/develop
