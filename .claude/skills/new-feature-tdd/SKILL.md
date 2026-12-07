---
name: new-feature-tdd
description: Build a feature as a vertical slice test-first (red → green → refactor) – migration, API with tests including access from another household, shared types, UI with Pane and Transloco, E2E, docs. Use when implementing a feature or screen from the specification.
argument-hint: '<feature>'
disable-model-invocation: true
---

# New feature via TDD: $ARGUMENTS

Rules: CLAUDE.md rules 6, 7, 8, 9 and 10 and the Definition of Done. Work on a `feature/<short-name>` branch created from `develop` (in its own worktree when delegated).

## 1. Read the specification and plan

- Screen descriptions in `docs/reference/screens/`, the data model and the API reference in `docs/reference/`, the ADRs in `docs/adr/`, decisions E1–E6 and the further decisions in `CLAUDE.md` (household permissions, offline read-only, account deletion).
- Write down the **list of behaviours** to test, layer by layer, before writing code.
- Write down the **open questions** – product (what should happen?), security (who may do this?), architecture (where does it belong?). Report them; do not decide them. Continue only with what is specified.
- If the feature needs something Pane does not provide, note it as a Pane candidate (`pane-conformance` skill) – do not build it.

## 2. The slice, layer by layer

Each layer follows red → green → refactor. Run the failing tests and keep the output for the report (**red phase is shown, not committed**). Commit each layer when it is green – test and implementation together, every commit green (`prepare-commit` skill).

1. **Database** – `new-migration` skill: tenant tables with `household_id` and composite foreign keys, reversible `down`, integration test against a real PostgreSQL.
2. **Domain** – unit tests for the rules: amounts in integer cents (never floating point), savings rates, tax exemption (E2: per person or couple, per year), permissions.
3. **Shared** – request/response types, enums and new error codes in `packages/shared`.
4. **API** – `new-endpoint` skill for every endpoint: DTO whitelist, household guard, problem+json codes, CSRF, rate limits, OpenAPI; tests for success, validation errors, unauthenticated, permissions and **access from another household → 404**.
5. **UI** in `apps/web/` (feature folder):
   - standalone components, signals, zoneless, `OnPush`, `strictTemplates`; Pane components first, FinTrack building blocks only where the specification names them;
   - component and service tests with the Angular default runner (Vitest): rendering of states (loading, empty, error, offline read-only), user interaction, form validation, the calls to the API service, error code → text mapping;
   - every text as a Transloco key in **German and English** (same keys in both files); numbers, dates and amounts in `de-DE` / `en-GB`, EUR, from integer cents;
   - E5: form input lives in memory only (never `localStorage` / IndexedDB) and survives the re-login dialog;
   - offline: read-only – write actions disabled with an explanation; the offline cache is per user.
6. **E2E** – Playwright tests for the main flow in the `de` and `en` projects, including what a member of another household must not see.

## 3. Acceptance

- All checks green: `pnpm lint`, `pnpm test`, `pnpm test:integration`, `pnpm test:e2e`, `pnpm build`, `pnpm check:pinning`, `pnpm docs:diagrams:check`. Name any script that does not exist yet.
- Run the `pane-conformance` skill and compare with the screen catalogue.

## 4. Docs

In the same branch (rule 10): screen description, data model and API reference (OpenAPI), arc42 sections, an ADR for every new decision (security decisions always), Diátaxis pages for users and – if configuration or operations change – for self-hosters, re-rendered diagrams, `CHANGELOG.md` → `Unreleased` (with "Notes for self-hosters" for migrations, environment variables and breaking changes). Commit as `docs(<feature>): …` or together with the code it describes.

## 5. Report

- Red-phase evidence per layer (the failing test names and assertion messages, shortened).
- Test results of every check; checks that do not exist yet.
- Commits (hash and subject), Pane conformance result and Pane candidates.
- Open product, security and architecture questions.

Then continue with the `feature-pr` skill.
