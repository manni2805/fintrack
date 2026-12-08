# 0007 – Stack and pnpm monorepo

- Status: accepted
- Date: 2026-12-08
- Deciders: the owner

## Context and problem statement

FinTrack is a self-hosted PWA with an API and a relational database, maintained by one person with Claude Code. It is the first app of a collection that shares the design system Pane (Angular). Which stack and which repository layout?

## Considered options

1. Separate repositories for web and API
2. One pnpm workspace: Angular PWA, NestJS API, shared package
3. A full-stack meta-framework (server-rendered)

## Decision outcome

Chosen option: "one pnpm workspace", because web and API change together and share types, error codes and the permission policy.

| Area     | Choice                                                                                         |
| -------- | ---------------------------------------------------------------------------------------------- |
| Web      | Angular 22 PWA: standalone components, signals, zoneless, `strictTemplates`; Pane; Transloco   |
| API      | NestJS 12 with TypeORM; schema changes only through migrations, never `synchronize`            |
| Database | PostgreSQL only (no SQLite or MySQL variant); Testcontainers in integration tests              |
| Shared   | `packages/shared` (`@fintrack/shared`): API types, error codes, enums, the permission policy   |
| Tooling  | pnpm workspace (`apps/*`, `packages/*`), Node 26 LTS, exact versions, Node scripts in `tools/` |
| Runtime  | Docker Compose: `web`, `api`, `postgres` (Mailpit in development)                              |

- Web and API are served from **one origin**: the `web` container serves the PWA and proxies `/api` to the `api` container. No CORS, cookies work with `SameSite=Lax`.
- PostgreSQL only, because the app needs composite foreign keys, partial unique indexes, `citext`, `jsonb` and a job queue in the database (pg-boss), and testing one database well beats supporting several.

### Consequences

- Good: one pull request changes web, API and shared types together; one CI.
- Good: Angular matches Pane; NestJS gives modules, guards and OpenAPI generation.
- Bad: two large frameworks to keep up to date (Dependabot groups both).
- Bad: no SQLite variant for very small installations.

## More information

- [arc42 §4 Solution strategy](../architecture/04-solution-strategy.md), [§5 Building blocks](../architecture/05-building-blocks.md)
