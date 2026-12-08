# 2 Constraints

## Technical

| Constraint                                                                                                                               | Background                                    |
| ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Angular 22 PWA, NestJS 12, TypeORM, PostgreSQL only                                                                                      | [ADR 0007](../adr/0007-stack-and-monorepo.md) |
| Pane (`@manni2805/pane`) pinned exactly; its brand book and component docs are binding; the package wins over the FinTrack specification | `CLAUDE.md` rule 7                            |
| Transloco for German and English; Pane switched through `PnI18n.setLang()`                                                               | [i18n](../reference/i18n.md)                  |
| Node.js 26 LTS, pnpm workspace, exact versions, 7-day minimum release age                                                                | `CLAUDE.md` rule 4                            |
| Every script runs on Windows (PowerShell) and Linux: Node scripts in `tools/`                                                            | development on Windows, CI on Linux           |
| Docker Compose (`web`, `api`, `postgres`; Mailpit in development), images pinned by digest                                               | [§7](07-deployment.md)                        |
| D2 with TALA for diagrams, pinned binary verified by checksum                                                                            | `CLAUDE.md` rule 11                           |

## Organisational

| Constraint                                                                                           | Background                              |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------- |
| One maintainer (the owner); Claude Code writes code, the owner reviews, approves merges and releases | `CLAUDE.md` rules 3 and subagents       |
| Git Flow with merge commits; Conventional Commits with a body; SemVer and Keep a Changelog           | `CLAUDE.md` rules 1, 2, 5               |
| Test-driven development; integration tests against a real PostgreSQL                                 | `CLAUDE.md` rule 6                      |
| English in the repository; product texts in German and English; no personal names                    | `CLAUDE.md` rule 9                      |
| License AGPL-3.0-or-later; dependencies must be compatible; no bank logos in the repository          | [ADR 0009](../adr/0009-license-agpl.md) |

## Conventions

- arc42 (this folder), ADRs in MADR format ([`docs/adr/`](../adr/README.md)), Diátaxis for user and self-hoster docs ([`docs/README.md`](../README.md)).
- API conventions: [ADR 0017](../adr/0017-api-conventions.md).
