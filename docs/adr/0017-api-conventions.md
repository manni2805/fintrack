# 0017 – API conventions

- Status: accepted
- Date: 2026-12-08
- Deciders: Claude Code (security-relevant parts delegated by the owner on 2026-12-07)

## Context and problem statement

The API is used by FinTrack's own web app (an Angular client generated from the OpenAPI document) and must enforce household isolation, money handling and validation the same way on every endpoint. Which conventions apply to every endpoint?

## Decision outcome

**Paths**

- Prefix `/api`. Household data lives under `/api/households/:hid/…`; single records also have short paths (`/api/goals/:id`) that load the household from the record and check membership ([ADR 0011](0011-household-permissions-and-isolation.md)).
- Resource names are English plurals in kebab case and match the data model (`bookings`, `exemption-orders`). The household id never comes from the body.

**Data**

- Amounts are integer **cents** in fields ending in `Cents` (`amountCents: 4500`), never floats or formatted strings. The API never formats numbers or dates; the client does, in `de-DE` or `en-GB`, currency EUR.
- Dates `YYYY-MM-DD`; timestamps ISO 8601 in UTC.
- **IDs are UUID v7, created on the device** for records that users create. The server accepts only v7 with a timestamp within ±24 hours of server time. A repeated `POST` with the same `id` and an identical body by the same user in the same household returns the existing resource (`200`); any other reuse answers `409` without details. IDs are not secret.
- **Undo** of a delete (bookings, usages) is a soft delete plus `POST …/restore` within the undo window (10 minutes); restore brings back the same record and is not bound by the ±24 hours rule above. Soft-deleted rows are invisible to every other endpoint and are purged after 24 hours ([data model](../reference/data-model.md#rules)).
- Lists: `?page=1&pageSize=10` (at most 100) → `{ items, total, page, pageSize }`; sorted by data, never by translated labels.
- Responses are DTOs, never entities.

**Errors**

- `application/problem+json` with `type`, `title`, `status`, a machine-readable **`code`** from `@fintrack/shared` (`ErrorCode`, e.g. `NOT_FOUND`, `VALIDATION_FAILED`) and **`params`** for values the text needs. Field errors are `errors: { <field>: { code, params } }`.
- The client translates: `errors.<CODE>` in the Transloco files, with the params as placeholders; params ending in `Cents` are formatted as money by the client. `title` and `detail` are English, for developers and logs only. No stack traces, SQL or internal ids of other households.
- Status codes: 400/422 validation, 401 no session, 403 visible but not permitted, 404 missing **or another household's**, 409 conflict, 429 rate limit (with `Retry-After`).

**Validation**

- Every body, query and path parameter goes through a DTO with a whitelist: unknown properties are rejected (`forbidNonWhitelisted`), types are transformed explicitly, server-owned fields (`householdId`, `createdBy`, `cycleNo`, `source`, `executedCount`, `deletedAt`) are never accepted.
- Names (of people, households, accounts, banks and savings goals) are trimmed, one line without control characters (field error `MATCHES`) and limited in Unicode code points (`MAX_LENGTH`), like `char_length` of PostgreSQL. A text that reaches the database must not contain NUL, which PostgreSQL refuses; the input check stops it, not a filter for database errors.
- E-mail addresses that are stored or get mail contain no white space, control characters or invisible characters (field error `IS_EMAIL`): the mail library splits the address at white space and drops invisible characters from a domain, so the mail would go to another address than the stored one. A quoted local part with a normal space is refused too, to keep the rule simple.
- The OpenAPI document is generated from the DTOs; the Angular client is generated from it.
- Open: the validation library – `class-validator` with Nest's `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`) or Zod schemas in `packages/shared` with a Nest adapter. It is decided with the first endpoint that has a body; either way the whitelist rule above holds.

### Implementation (accounts API, 2026-12-14)

- Accounts are the first records with an id from the device. `assertClientId()` in `apps/api/src/common/client-id.ts` checks version and time window; outside the window the answer is the field error `id: CLIENT_ID_OUT_OF_WINDOW`, whose text asks the user to check the clock of the device.
- “An identical body” means: the values of the request equal the **stored** ones. No copy or hash of the first request is kept. If the record was edited before the request is repeated, the answer is `409`, which is safe: nothing is created or overwritten.
- Every other reuse of an id answers `409 ID_CONFLICT`, the same for an id in the same household, in another one or of another user. That an id exists somewhere is no secret worth hiding: ids are random and not secret, and the answer says nothing about the record.
- **Exception to the rule for lists:** `GET /api/households/:hid/accounts` answers a plain array. The page always shows every account with the total, and a household has at most 100 accounts (`409 ACCOUNT_LIMIT_REACHED`). Lists that grow with use, such as bookings, stay paged.

### Implementation (savings goals API, 2026-12-14)

- The list of goals is the second plain array, for the same reason as the accounts: S02 shows all of them, and a household has at most 100 (`409 GOAL_LIMIT_REACHED`).
- **A repeated create** compares the values with the stored goal as for accounts; a missing `dueDate` or `repeatRule` counts as its default. Exception: if the user can no longer see the accounts, `accountId` is not compared. The goal is theirs and the request was already done, so they get `200` with `accountId: null`; a `409` for another account would tell where the money is kept now.
- **Dates** stay strings from the request to the column and back. `isCalendarDate()` in `packages/shared` accepts real days from 2000-01-01 to 2199-12-31 (field error `IS_DATE_STRING`), and the database connection reads `date` columns as text. The default of the driver is midnight in the time zone of the process, which can be another day.
- **A body with variants**, such as `repeatRule`, refuses a field that the chosen variant does not have with `UNKNOWN_FIELD`, like a field that no variant has.
- An id of another record in the body that the user cannot use is a field error (`accountId: ACCOUNT_UNKNOWN`), not 404 ([ADR 0011](0011-household-permissions-and-isolation.md#implementation-savings-goals-api-2026-12-14)).

### Consequences

- Good: one predictable shape for every endpoint; translation stays in the client; cents end to end.
- Bad: every endpoint needs its DTOs and the cross-household test, even simple ones.

## More information

- [api.md](../reference/api.md), [`packages/shared/src/error-code.ts`](../../packages/shared/src/error-code.ts)
