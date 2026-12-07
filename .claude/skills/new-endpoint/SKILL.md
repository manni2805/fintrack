---
name: new-endpoint
description: Add or change a NestJS API endpoint test-first – DTO whitelist validation, household guard, problem+json error codes from packages/shared, CSRF, rate limits, OpenAPI, and tests for success, validation errors, unauthenticated access and access from another household. Use for every new or changed endpoint in apps/api.
argument-hint: '<METHOD /path>'
---

# New endpoint: $ARGUMENTS

Rules: CLAUDE.md rules 6, 8 and 10 and the API reference in `docs/reference/`.

## 1. Read first

- The API reference and the screen descriptions that use the endpoint; the data model; the ADRs on authentication, errors and permissions; decisions on household permissions (admin, `can_edit`, account owner, `share_*` flags).
- The existing module of the feature in `apps/api` and the central building blocks: authentication guard, household guard, CSRF guard, rate limiter, problem+json filter, audit log. If a building block the endpoint needs does not exist yet, **report it** – do not build a local replacement inside the feature.
- Open product, security or architecture questions (who may do this? what does the other household see?) are reported, not decided.

## 2. Rules

- **Authentication** is required by default. A public endpoint needs a reason in the PR and, if it is a security decision, an ADR.
- **Household isolation:** the household is identified as the API reference defines it (e.g. a route parameter) and checked by the central household guard against the signed-in user's memberships – never taken from the request body. Every query is scoped by `household_id` (repository or query builder `WHERE household_id = :householdId`); a `findOne({ where: { id } })` without the household is a bug. Data of a household the user does not belong to answers **404**, never 403, so its existence is not revealed. Permissions inside the user's own household (`can_edit`, account owner, admin, `share_*`) follow the API reference; if it does not say which status code applies, report it.
- **Input validation:** request DTOs with `class-validator`; the global `ValidationPipe` runs with `whitelist`, `forbidNonWhitelisted` and `transform`. Every property has a type, bounds and lengths; IDs are UUIDs; amounts are **integers in cents** with bounds; dates are ISO strings. Never accept fields that the server owns (`household_id`, `user_id`, `created_at`, roles).
- **Responses:** explicit response DTOs mapped from entities – never return entities (no hashes, tokens or internal columns). Amounts stay integer cents; formatting happens in the web app.
- **Errors:** `application/problem+json` (RFC 9457) through the global filter, with an error `code` from `packages/shared`. New codes are added there, get German and English texts in the web app, and are documented in the API reference. No stack traces, SQL errors or internal IDs in responses.
- **CSRF:** every state-changing method (`POST`, `PUT`, `PATCH`, `DELETE`) is protected by the global synchronizer token and the `Origin` / `Sec-Fetch-Site` check; never exempt an endpoint. `GET` has no side effects.
- **Rate limiting** for sign-in, password reset, invitations, and anything that sends mail, reveals whether an account exists, or is expensive (exports).
- **Security events** (sign-in, failed sign-in, password change, invitation, role or permission change, export) go to the audit log. Logs never contain personal data, amounts, tokens or passwords.
- **Exports** (CSV, PDF – E4): CSV cells are protected against formula injection; texts in the user's language; online only.
- **Shared types:** request and response types and enums live in `packages/shared` and are used by both apps.
- **OpenAPI:** `@ApiTags`, `@ApiOperation`, response decorators for success and for every problem+json response with its code, DTO properties documented. Regenerate the OpenAPI document if a script exists.

## 3. Red – write the tests first

API tests against the Nest application with a real PostgreSQL (Testcontainers; **no database or repository mocks**), with two households and users seeded per test:

1. **Success** – status, body shape, and the effect in the database.
2. **Validation errors** – missing and invalid fields, out-of-range amounts, unknown properties rejected; status and problem+json `code`.
3. **Unauthenticated** – no or expired session → 401 with its code.
4. **Another household** – a member of household B reading, changing or deleting a resource of household A gets **404**; for writes, assert that nothing changed in the database. Also a resource ID of household A used under the route of household B.
5. **Permissions** inside the household (member without `can_edit`, not the account owner, `share_*` off) as the API reference defines them.
6. **CSRF** – a state-changing request without a valid token or with a foreign `Origin` is rejected.
7. **Rate limit** – where it applies, the request after the limit gets 429 with its code.

Domain logic used by the endpoint (amounts in cents, savings rates, tax exemption, permissions) gets unit tests. Run the tests and keep the failing output for the report (red phase, not committed).

## 4. Green – implement

Controller → service → repository in the feature module, using the central guards and filters. Run `pnpm test`, `pnpm test:integration`, `pnpm lint`, `pnpm build` until green. If a script does not exist yet, say so.

## 5. Docs and changelog

- API reference (and the generated OpenAPI), error codes, and the arc42 sections touched; an ADR for every security decision.
- `CHANGELOG.md` → `Unreleased`; changes to the API contract that break clients are breaking changes.
- Commit with the `prepare-commit` skill (scope `api` or the feature).
