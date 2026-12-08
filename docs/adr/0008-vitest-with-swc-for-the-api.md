# 0008 – Vitest with unplugin-swc as the API test runner

- Status: accepted
- Date: 2026-12-08
- Deciders: the owner

## Context and problem statement

NestJS 12 is published as ESM only, and the API is an ES module (`"type": "module"`). Nest's dependency injection needs decorator metadata (`emitDecoratorMetadata`). The web app already uses Vitest through the Angular builder. Which runner do the API tests use?

## Considered options

1. Jest with `ts-jest` (the Nest CLI default for years)
2. Vitest with Vite's default esbuild transform
3. Vitest with `unplugin-swc`

## Decision outcome

Chosen option: "Vitest with `unplugin-swc`", because Jest's ESM support is still experimental (`--experimental-vm-modules`) and esbuild cannot emit decorator metadata, while SWC can.

- `apps/api/vitest.config.ts` compiles the sources with SWC (`module.type: es6`).
- Unit tests and API tests (`supertest` against the Nest app) run with `pnpm test`; integration tests against PostgreSQL (Testcontainers) get their own script `pnpm test:integration`.

### Consequences

- Good: one runner in the whole repository (web, API, shared, tools); native ESM.
- Good: fast, and `vi` mocks only where no database is involved (no database mocks, `CLAUDE.md` rule 6).
- Bad: the Nest testing documentation shows Jest; examples need translating.
- Bad: one more build plugin (`unplugin-swc`, `@swc/core`) to keep pinned; `@swc/core` has its install script disabled and uses its prebuilt binary package.

## More information

- [docs/development.md → Tests](../development.md#tests)
