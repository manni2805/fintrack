# REST API

Imported on 2026-12-08 from the groundwork API draft of 30 Nov 2026 and updated to ADRs [0010](../adr/0010-instance-setup-and-registration-mode.md), [0011](../adr/0011-household-permissions-and-isolation.md), [0012](../adr/0012-passwords-and-sessions.md), [0014](../adr/0014-offline-read-only.md), [0015](../adr/0015-public-health-endpoint.md) and [0017](../adr/0017-api-conventions.md) and to the [data model](data-model.md). It is the plan for the endpoints; the binding contract of an implemented endpoint is the OpenAPI document generated from NestJS. Implemented so far: `GET /api/health`, `GET /api/config`, `POST /api/setup`, the sign-in endpoints `GET /api/auth/csrf`, `POST /api/auth/login`, `POST /api/auth/logout` and `GET /api/auth/me`, sign-up with app and household invitations (`POST /api/auth/register`, `POST /api/invitations/preview`), `POST /api/auth/password/reset`, `PUT /api/auth/password`, the session list (`GET`/`DELETE /api/me/sessions…`), `GET`/`PATCH /api/me/preferences` (without notifications, views and layouts) and `PATCH /api/me` (display name only). App invitations and reset links are created with the [CLI](#cli) for now. Households API, part 1: every endpoint of [households](#households) and `POST /api/invitations/accept`; invitations by link only (no mail yet).

## Principles

The conventions of [ADR 0017](../adr/0017-api-conventions.md) apply to every endpoint. In short:

- Prefix `/api`, one origin with the web app. Household data under `/api/households/:hid/…`; short paths for single records (`/api/goals/:id`) derive the household from the record.
- Authentication by the session cookie `__Host-fintrack_session` (`HttpOnly`, `Secure`, `SameSite=Lax`). Every state-changing request carries `X-CSRF-Token` (synchronizer token from `GET /api/auth/csrf`) and must come from the app's origin (`Origin`, `Sec-Fetch-Site`) ([ADR 0012](../adr/0012-passwords-and-sessions.md)).
- Amounts as integer cents (`amountCents: 4500`); dates `YYYY-MM-DD`; timestamps ISO 8601 UTC. The API never formats numbers or dates.
- New records: the device sends a UUID v7 `id`. A repeated `POST` with the same `id` and identical body by the same user in the same household returns the existing resource (`200`); any other reuse answers `409`.
- Undo: bookings and usages are soft-deleted; `POST …/restore` within the undo window (10 minutes) brings them back with the same id. Restore is not bound by the ±24 h rule for client ids ([data model](data-model.md#rules)).
- `GET` has no side effects, with one deliberate exception: `GET /api/auth/csrf` creates an anonymous pre-session when there is none (rate-limited, changes no data).
- Lists: `?page=1&pageSize=10` (max 100) → `{ items, total, page, pageSize }`; sorted by data, never by translated labels.
- Errors as `application/problem+json` with `code` (from `ErrorCode` in `@fintrack/shared`) and `params`; field errors in `errors: { <field>: { code, params } }`.
- Another household's data answers **404**; a visible action without permission answers **403** ([ADR 0011](../adr/0011-household-permissions-and-isolation.md)).
- DTO whitelist validation; unknown fields are rejected; server-owned fields are never accepted.
- Responses carry `Cache-Control: private, no-cache` (exports and tokens: `no-store`) and an `ETag` on reads. The service worker caches only successful `GET /api/**` responses of the signed-in user; it never caches exports ([ADR 0014](../adr/0014-offline-read-only.md)).
- Rate limits per IP and per account on sign-in, sign-up, setup, password reset, invitations, password change, account deletion, export and the test notification (planned; the limits in force are listed under [rate limits](#rate-limits)); every other route except `GET /api/health` has the global limit. `429` with `Retry-After`. The client IP comes from the `web` container, the only proxy hop the API trusts ([ADR 0012](../adr/0012-passwords-and-sessions.md)).

## Language

- The API returns data, error codes and parameters, not sentences. The client looks the code up in its translation files (`errors.<CODE>`).
  - Example: `{ "amountCents": { "code": "WITHDRAWAL_EXCEEDS_SAVED", "params": { "maxCents": 49500 } } }` → German “Höchstens 495,00 € – so viel ist angespart.”, English “At most €495.00 – that’s how much is saved.” Params ending in `Cents` are formatted as money by the client and keep their name as the placeholder (`{maxCents}`).
  - `title` and `detail` are English and meant for developers and logs only.
- The server renders text itself only where no client is involved: mails, Web Push texts and CSV/PDF exports. It then uses: explicit `lang` parameter (export) → `user_preferences.language_code` → `Accept-Language` → `en`. Mails and push texts take their translations from `packages/shared`.
- `user_preferences.language_code` is `null` until the user chooses; sign-up and setup send the language used before (`language` field).

## Mail

Optional ([ADR 0001](../adr/0001-optional-smtp-mail.md)). The `api` container reads the SMTP host, port, TLS mode, user, password (or password file) and sender from environment variables; the variables are `SMTP_HOST`, `SMTP_PORT`, `SMTP_TLS_MODE`, `SMTP_USER`, `SMTP_PASSWORD` / `SMTP_PASSWORD_FILE` and `SMTP_FROM` ([configuration reference](configuration.md)). Mail is enabled exactly when `SMTP_HOST` is set. Links in mails and copied links are built **only** from `APP_URL`, never from the `Host` header. A reset mail uses the recipient's language; an invitation mail the inviter's language. Without SMTP, `GET /api/config` reports `mailEnabled: false` and the app offers “Copy link” instead.

## Permissions

The permission matrix is in [ADR 0011](../adr/0011-household-permissions-and-isolation.md) and is implemented once as a policy in `packages/shared`. The column **Who** below uses:

| Mark           | Meaning                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------ |
| public         | no session needed (rate-limited; state-changing calls need the pre-session CSRF token)                             |
| user           | signed in                                                                                                          |
| member         | member of `:hid`; reads only where the area is shared (`share_*`) or the user is admin                             |
| editor         | admin, or member with `can_edit` while the area is shared                                                          |
| owner/admin    | the account's owner or an admin                                                                                    |
| owner/editor   | the account's owner, an admin, or a member with `can_edit` (while `share_balances`)                                |
| manager        | E2: the managing user, i.e. the admin of the owning private household; never through another household             |
| reader         | E2: the manager, or a member of a household the holder is shared into while it has `share_exemption` on; read-only |
| admin          | household admin                                                                                                    |
| instance admin | `app_user.is_instance_admin`                                                                                       |

Every endpoint has a test for access from another household (404, writes change nothing). E2 has additional cross-household tests, see [tax exemption](#tax-exemption-e2).

## Rate limits

Every route except `GET /api/health` shares the global limit of **300 requests per minute per client address** (counters in memory, [ADR 0020](../adr/0020-client-address-and-rate-limits.md)). On top of it these limits count in PostgreSQL (`rate_limit_counter`, fixed windows; [ADR 0012](../adr/0012-passwords-and-sessions.md)):

| Endpoint                                               | Per                        | Limit                           | Notes                                                                                                                                                                                                                      |
| ------------------------------------------------------ | -------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/auth/csrf`, when it creates a session        | client address             | 30 per 15 minutes               | reading the token of an existing session is not counted; a request with a foreign `Origin` or a `Sec-Fetch-Site` other than `same-origin` gets `403 CSRF_INVALID` and no session                                           |
| `POST /api/auth/login`                                 | client address             | 20 per 15 minutes               | every attempt; checked first, a refused attempt does not count for the account                                                                                                                                             |
| `POST /api/auth/login`                                 | account and client address | 5 per minute, 10 per 15 minutes | the normalised e-mail address as typed, whether an account exists or not; every attempt counts, a successful sign-in clears the counters (progressive delay); attempts from one address never block the account at another |
| `POST /api/auth/login`                                 | account                    | 100 per hour                    | from all addresses together; bounds distributed guessing (one address can make at most 80 attempts an hour)                                                                                                                |
| `POST /api/setup`                                      | client address             | 10 per 15 minutes               |                                                                                                                                                                                                                            |
| `POST /api/auth/register`                              | client address             | 10 per 15 minutes               | every attempt, including refused ones (`REGISTRATION_CLOSED`, `EMAIL_TAKEN`); bounds probing for registered addresses                                                                                                      |
| `POST /api/invitations/preview`                        | client address             | 30 per 15 minutes               | tokens have 256 bits and cannot be guessed; the limit only bounds load                                                                                                                                                     |
| `POST /api/auth/password/reset`                        | client address             | 10 per 15 minutes               | no limit per account: the account is known only from a valid token                                                                                                                                                         |
| `PUT /api/auth/password`                               | client address             | 20 per 15 minutes               | checked first; a refused attempt does not count for the account                                                                                                                                                            |
| `PUT /api/auth/password`                               | account                    | 5 per 15 minutes                | every attempt counts, a successful change clears it; bounds guessing the current password with a stolen session                                                                                                            |
| `POST /api/households/:hid/invitations`, `…/:id/renew` | account                    | 20 per 15 minutes               | both endpoints share the counter                                                                                                                                                                                           |
| `POST /api/invitations/accept`                         | account                    | 20 per 15 minutes               | every attempt counts, also unknown tokens                                                                                                                                                                                  |
| `DELETE /api/me/sessions`, `…/:publicId`               | account                    | 30 per 15 minutes               | both endpoints share the counter                                                                                                                                                                                           |

An IPv6 client address counts as its /64 prefix. A refused request answers `429 RATE_LIMITED` with `Retry-After` in seconds until the longest exceeded window ends; the body is the same for every limit and for known and unknown accounts. Only requests that pass the CSRF check are counted. The first refusal per window and key is written to the audit log (`rateLimit.exceeded`).

## Endpoints

### Configuration and health

| Method | Path          | Purpose                                                                                                                                                   | Who    | Page          |
| ------ | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------- |
| GET    | `/api/config` | `{ setupRequired, registrationMode, mailEnabled }`; no versions or secrets. `pushEnabled` and `sourceUrl` are added with Web Push and the About page      | public | app start     |
| GET    | `/api/health` | `200 {"status":"ok"}`; no version or dependency details; never touches the database; not rate-limited ([ADR 0015](../adr/0015-public-health-endpoint.md)) | public | Docker, tests |

### Setup, registration and invitations

| Method | Path                                       | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Who            | Page       |
| ------ | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ---------- |
| POST   | `/api/setup`                               | create the instance admin (name 1–100 characters, e-mail, password, language) and its private household; sign in (`204`, new session cookie). Only while no user exists, otherwise `409 SETUP_ALREADY_COMPLETED`; password field errors `PASSWORD_TOO_SHORT`, `PASSWORD_TOO_LONG`, `PASSWORD_TOO_COMMON`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | public         | A00        |
| POST   | `/api/auth/register`                       | sign up with display name, e-mail, password and language (the name is not a login); optional `invitationToken`. Never before the instance setup (`403 REGISTRATION_CLOSED`: the first account is the instance admin, A00). Allowed in `open` mode; in `invite` mode with an app invitation token (a bound invitation only for exactly that address, else `403 INVITATION_EMAIL_MISMATCH`); with a household invitation token in `open` mode, and in `invite` or `closed` mode while `household_invite_signup` is on – the new account joins the household as a member with the invited permission, and it becomes the active household; `403 REGISTRATION_CLOSED` otherwise (the invitation stays usable), and in `closed` mode without `household_invite_signup` before any token is looked at. A token that is given is checked and used up even in `open` mode (`404 INVITATION_INVALID`). `409 EMAIL_TAKEN` (A02) only after these checks and the password policy, so a visitor who may not sign up learns nothing about accounts. `204` with a new session, like setup. | public         | A02, A05   |
| POST   | `/api/invitations/preview`                 | `{ token }` → `{ kind, expiresAt, boundToEmail, signupAllowed, household }` – the address of a bound invitation is never returned; `signupAllowed` says whether a signed-out visitor may create an account with it (`false` in `closed` mode and before the instance setup). `household` is `{ name, inviterName, canEdit }` for a household invitation (`signupAllowed` per the table below) and `null` for an app invitation. `404 INVITATION_INVALID` for unknown, expired, used or revoked tokens alike                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | public         | A05        |
| POST   | `/api/invitations/accept`                  | `{ token }` → join the household (signed in). An e-mail invitation is accepted only by the account with exactly that address (compared case-insensitively after normalisation), otherwise `403 INVITATION_EMAIL_MISMATCH`. `200` with the household summary `{ id, name, isPrivate, role, canEdit, memberCount }`: joined as `member` with the invited `canEdit`, and it becomes the active household. `409 ALREADY_MEMBER` for a member (the invitation stays usable); `404 INVITATION_INVALID` for unknown, expired, used and revoked tokens and for app invitations, which are used during sign-up                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | user           | A05        |
| GET    | `/api/admin/invitations`                   | app invitations                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | instance admin | later      |
| POST   | `/api/admin/invitations`                   | create an app invitation (`email` optional); returns the link **once**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | instance admin | later, CLI |
| DELETE | `/api/admin/invitations/:id`               | revoke                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | instance admin | later      |
| GET    | `/api/admin/users`                         | users of the instance (name, e-mail, created)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | instance admin | later      |
| POST   | `/api/admin/users/:id/password-reset-link` | create a reset link (24 h); returns it **once**; audit event                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | instance admin | later, CLI |

The registration mode and `household_invite_signup` are changed in the admin screens (later) or in the database; there is no endpoint for them yet ([ADR 0010](../adr/0010-instance-setup-and-registration-mode.md)).

**Who may accept a household invitation without an account**

| `REGISTRATION_MODE` | `household_invite_signup` | Signed-out visitor with a household invitation    |
| ------------------- | ------------------------- | ------------------------------------------------- |
| `open`              | any                       | may sign up (anyone may), then joins              |
| `invite`, `closed`  | `false` (default)         | must sign in with an existing account; no sign-up |
| `invite`, `closed`  | `true`                    | may sign up during acceptance, then joins         |

### Authentication and account

| Method    | Path                         | Purpose                                                                                                                                                                                                                                                                                                                                                                                          | Who    | Page                    |
| --------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ | ----------------------- |
| GET       | `/api/auth/csrf`             | CSRF token of the current session; creates an anonymous pre-session if there is none – the one deliberate `GET` with a side effect (rate-limited, no data change)                                                                                                                                                                                                                                | public | app start, D02          |
| POST      | `/api/auth/login`            | sign in with e-mail and password (no username); `204` with a new session (rotation), then fetch the new CSRF token; uniform `401 INVALID_CREDENTIALS`                                                                                                                                                                                                                                            | public | A03, D02                |
| POST      | `/api/auth/logout`           | delete the session; `204`, cookie cleared, `Clear-Site-Data: "cache"`                                                                                                                                                                                                                                                                                                                            | user   | D01                     |
| GET       | `/api/auth/me`               | `{ user: { id, name, email, isInstanceAdmin }, preferences: { theme, accent, palette, language }, households: [{ id, name, isPrivate, role, canEdit }], activeHouseholdId }`                                                                                                                                                                                                                     | user   | app start               |
| POST      | `/api/auth/password/forgot`  | request a reset mail (only with SMTP); always the same response. Not built yet: it comes with mail; without SMTP the admin creates the link with the CLI                                                                                                                                                                                                                                         | public | A04                     |
| POST      | `/api/auth/password/reset`   | `{ token, password }` → `204`; uses the link up, ends **all** sessions of the account (sign in afterwards) and clears its per-account sign-in limit. `404 RESET_TOKEN_INVALID` for unknown, expired, used or replaced links alike; password field errors as in setup (the link stays usable)                                                                                                     | public | A04                     |
| PUT       | `/api/auth/password`         | `{ currentPassword, newPassword }` → `204` with a new session cookie (fetch the new CSRF token); ends all other sessions and an unused reset link. Field errors `currentPassword: CURRENT_PASSWORD_INCORRECT` and the policy errors on `newPassword`, reported together                                                                                                                          | user   | B25                     |
| DELETE    | `/api/auth/account`          | delete own account (password required)                                                                                                                                                                                                                                                                                                                                                           | user   | B26                     |
| GET       | `/api/me/sessions`           | own unexpired signed-in sessions, the current one first: `[{ publicId, createdAt, lastSeenAt, userAgent, current }]` (`userAgent` at most 200 characters or `null`; the internal session id is never sent)                                                                                                                                                                                       | user   | S15                     |
| DELETE    | `/api/me/sessions/:publicId` | end one session (`204`); another user's or an unknown id `404 NOT_FOUND`; ending the current one signs out (cookie cleared, `Clear-Site-Data: "cache"`). `DELETE /api/me/sessions` ends all others                                                                                                                                                                                               | user   | S15                     |
| PATCH     | `/api/me`                    | name, username, photo; e-mail only with the current password. Implemented: `{ name }` (1–100 characters, trimmed) → the user as in `GET /api/auth/me`                                                                                                                                                                                                                                            | user   | S15                     |
| GET/PATCH | `/api/me/preferences`        | active household, theme, accent, palette, language, notifications, view, layout (merged per page key). Implemented: `{ activeHouseholdId, theme, accent, palette, language }`; `PATCH` changes only the fields sent (`null` is rejected) and answers with all of them; a household the user is not a member of answers `404 NOT_FOUND`. Notifications, views and layouts come with their screens | user   | S16, S19, B17, B23, B24 |

### Households

| Method | Path                                         | Purpose                                                                                                                                                                                      | Who    | Page     |
| ------ | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------- |
| GET    | `/api/households`                            | own households with role                                                                                                                                                                     | user   | B17      |
| POST   | `/api/households`                            | create a shared household; the creator becomes admin                                                                                                                                         | user   | B18      |
| GET    | `/api/households/:hid`                       | household with sharing switches                                                                                                                                                              | member | S13      |
| GET    | `/api/households/:hid/members`               | members with role and permission                                                                                                                                                             | member | S13      |
| PATCH  | `/api/households/:hid`                       | name, sharing switches                                                                                                                                                                       | admin  | B19, S13 |
| DELETE | `/api/households/:hid`                       | dissolve (not the private household)                                                                                                                                                         | admin  | S13      |
| POST   | `/api/households/:hid/leave`                 | leave; the last admin must hand over first                                                                                                                                                   | member | S13      |
| PATCH  | `/api/households/:hid/members/:userId`       | `{ role, canEdit }`; the last admin cannot be demoted                                                                                                                                        | admin  | B22      |
| DELETE | `/api/households/:hid/members/:userId`       | remove a member                                                                                                                                                                              | admin  | B22      |
| GET    | `/api/households/:hid/invitations`           | invitations with derived status                                                                                                                                                              | admin  | S13      |
| POST   | `/api/households/:hid/invitations`           | invite by e-mail (only with SMTP; bound to that address) or by link (not bound, anyone with the link can accept); single use, 7 days; the link is returned **once** (`link` in the 201 body) | admin  | B20      |
| POST   | `/api/households/:hid/invitations/:id/renew` | new token and 7 more days; the old link becomes invalid; mails again or returns the new link once                                                                                            | admin  | B21      |
| DELETE | `/api/households/:hid/invitations/:id`       | revoke                                                                                                                                                                                       | admin  | B21      |

No invitations into a private household. Accepting: see [setup, registration and invitations](#setup-registration-and-invitations).

Implemented (households API, part 1):

- Every route under `/api/households/:hid` passes the global household guard: it resolves the membership once and asks the shared policy (`packages/shared/src/household-permissions.ts`) about the action the route declares. Not a member, an unknown or a malformed `:hid`: `404 NOT_FOUND`; visible but not allowed: `403 FORBIDDEN`. Writes check the membership again under the lock of the household row. A route with `:hid` that declares no action fails closed (`500`).
- `GET /api/households` → `[{ id, name, isPrivate, role, canEdit, memberCount }]`, the private household first. `POST` `{ name }` (trimmed, 1–30 characters, not the name of another of the user's households: field error `HOUSEHOLD_NAME_TAKEN`) → `201` with the household; the creator becomes admin with `canEdit`, and it becomes the active household. Households get server-generated UUID v7 ids for now; client-generated ids (principles above) are open.
- `GET /api/households/:hid` adds `shareGoals`, `shareRates`, `shareBalances`, `shareExemption` and `createdAt`. `PATCH` changes only the fields sent; the private household can be renamed, its switches answer `403`. `DELETE` dissolves a shared household with its memberships and invitations; members whose active household it was fall back to their private one.
- `GET …/members` → `[{ userId, name, email, role, canEdit, joinedAt }]` in joining order; `email` only for admins, `null` for everyone else. `PATCH …/members/:userId` `{ role?, canEdit? }` answers the member; `DELETE` removes, and removing oneself is leaving. The last admin cannot be demoted, leave or be removed while others remain (`409 LAST_ADMIN`); the last member leaving deletes the household. A user id that is not a member answers `404`, a malformed one `400`.
- Invitations by link only: a body with `email` answers `400 VALIDATION_FAILED` with the field error `email: MAIL_DISABLED` until mail exists. `POST …/invitations` `{ canEdit }` → `201` `{ id, via, email, status, canEdit, createdAt, expiresAt, invitedByName, link }`. The list (`?page=1&pageSize=10`, at most 100) → `{ items, total, page, pageSize }`, newest first, without links. Renew → `200` with a new `link`, also for an expired invitation; revoke → `204`, a second time changes nothing; an accepted invitation answers `409 INVITATION_INVALID` to both, a revoked one to renew.

### Overview

| Method | Path                            | Purpose                                                                                      | Who    | Page |
| ------ | ------------------------------- | -------------------------------------------------------------------------------------------- | ------ | ---- |
| GET    | `/api/households/:hid/overview` | key figures, goals coming due, recent bookings, data of enabled sections – only shared areas | member | S01  |

### Accounts

| Method | Path                                 | Purpose                                            | Who          | Page |
| ------ | ------------------------------------ | -------------------------------------------------- | ------------ | ---- |
| GET    | `/api/households/:hid/accounts`      | list                                               | member       | S06  |
| POST   | `/api/households/:hid/accounts`      | create; the creator becomes the owner              | editor       | B09  |
| GET    | `/api/accounts/:id`                  | detail                                             | member       | S07  |
| GET    | `/api/accounts/:id/goals`            | savings goals using the account                    | member       | S07  |
| PATCH  | `/api/accounts/:id`                  | edit the account itself (name, bank, type)         | owner/admin  | B09  |
| DELETE | `/api/accounts/:id`                  | delete; `409 ACCOUNT_HAS_GOALS` while goals use it | owner/admin  | S07  |
| PUT    | `/api/accounts/:id/balance`          | set the balance                                    | owner/editor | B10  |
| POST   | `/api/accounts/:id/attention/ignore` | “Ignore” on the “Check balance” banner (proposal)  | owner/editor | S07  |

### Savings goals, savings rates, bookings

| Method | Path                                   | Purpose                                                                                                        | Who                    | Page     |
| ------ | -------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------- | -------- |
| GET    | `/api/households/:hid/goals`           | list with progress and rate summary                                                                            | member                 | S02      |
| POST   | `/api/households/:hid/goals`           | create                                                                                                         | editor                 | B01      |
| GET    | `/api/goals/:id`                       | detail with progress and current cycle                                                                         | member                 | S03      |
| GET    | `/api/goals/:id/cycles`                | completed cycles with booking counts (for S04 grouping)                                                        | member                 | S03, S04 |
| PATCH  | `/api/goals/:id`                       | edit                                                                                                           | editor                 | B02      |
| DELETE | `/api/goals/:id`                       | delete (with its rates, bookings and cycles; no Undo)                                                          | editor                 | S03      |
| GET    | `/api/goals/:id/rates`                 | savings rates                                                                                                  | member (`share_rates`) | S03      |
| POST   | `/api/goals/:id/rates`                 | create                                                                                                         | editor (`share_rates`) | B06      |
| PATCH  | `/api/rates/:id`                       | edit                                                                                                           | editor (`share_rates`) | B07      |
| POST   | `/api/rates/:id/end`                   | end                                                                                                            | editor (`share_rates`) | B07      |
| GET    | `/api/households/:hid/bookings`        | filters `year`, `month` (multiple), `accountId`, `goalId`, `rateId`, `type`, `cycleNo`                         | member                 | S04, S08 |
| POST   | `/api/households/:hid/bookings`        | create; the response has the new goal state and `events` (`goalReached`, `cycleRestarted`)                     | editor                 | B03, B04 |
| GET    | `/api/bookings/:id`                    | detail                                                                                                         | member                 | S05      |
| PATCH  | `/api/bookings/:id`                    | edit                                                                                                           | editor                 | B05      |
| DELETE | `/api/bookings/:id`                    | soft delete (Undo)                                                                                             | editor                 | S05      |
| POST   | `/api/bookings/:id/restore`            | Undo within the undo window                                                                                    | editor                 | S05      |
| GET    | `/api/households/:hid/bookings/export` | `format=csv\|pdf&lang=de\|en` and the list filters; `Content-Disposition: attachment`, `no-store`; online only | member                 | B11      |

`goalId`, `accountId`, `rateId` in bodies and filters must belong to the same household (composite keys; otherwise 404).

### Tax exemption (E2)

Per person or couple ([ADR 0002](../adr/0002-tax-exemption-per-person.md)). All data of a holder lives in the managing user's **private household** (the owning household); a shared household sees it only through a share and only read-only ([ADR 0011](../adr/0011-household-permissions-and-isolation.md#exception-tax-exemption-shared-into-another-household)). The screens are a UI proposal pending the owner's approval.

| Method | Path                                            | Purpose                                                                                                                                | Who     | Page      |
| ------ | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------- | --------- |
| GET    | `/api/households/:hid/persons`                  | persons of the owning household                                                                                                        | manager | S09, B15  |
| POST   | `/api/households/:hid/persons`                  | add a person without an account (only in the own private household)                                                                    | manager | S09       |
| PATCH  | `/api/persons/:id`                              | rename                                                                                                                                 | manager | S09       |
| DELETE | `/api/persons/:id`                              | delete a person without an account and without holders                                                                                 | manager | S09       |
| GET    | `/api/households/:hid/exemption-holders`        | holders visible in `:hid`: in the owning household all of them, in a shared household those shared into it (with `share_exemption` on) | reader  | S09       |
| GET    | `/api/exemption-holders/:id/shares`             | households the holder is shared into                                                                                                   | manager | S09       |
| PUT    | `/api/exemption-holders/:id/shares/:hid`        | share the holder into the shared household `:hid` (the manager must be a member of it); idempotent                                     | manager | S09       |
| DELETE | `/api/exemption-holders/:id/shares/:hid`        | remove the share                                                                                                                       | manager | S09       |
| GET    | `/api/households/:hid/exemption-years?taxYear=` | exemption years visible in `:hid` (owning household, or shared into it) with holder, allowance and sums                                | reader  | S09       |
| POST   | `/api/households/:hid/exemption-years`          | `{ id, taxYear, personIds }` (one person: single, two: joint; the holder is found or created); only in the owning household            | manager | S09, B15  |
| GET    | `/api/exemption-years/:id`                      | year with orders, usage sums and allowance                                                                                             | reader  | S09       |
| PATCH  | `/api/exemption-years/:id`                      | assessment: `{ personIds }` (switch to joint merges, see data model)                                                                   | manager | B15       |
| POST   | `/api/exemption-years/:id/rollover`             | `{ orders: [{ bankKey, bankName, amountCents }] }` → next year                                                                         | manager | S09 (B29) |
| GET    | `/api/exemption-years/:id/report`               | annual report as data (findings as codes + params); `?format=text&lang=` for B16                                                       | reader  | S11, B16  |
| POST   | `/api/exemption-years/:id/orders`               | create an order                                                                                                                        | manager | B12       |
| GET    | `/api/exemption-orders/:id`                     | order with usages                                                                                                                      | reader  | S10       |
| PATCH  | `/api/exemption-orders/:id`                     | edit                                                                                                                                   | manager | B12       |
| DELETE | `/api/exemption-orders/:id`                     | delete (only without usages)                                                                                                           | manager | B12       |
| GET    | `/api/exemption-years/:id/usages`               | filters `orderId`, `month`; paged                                                                                                      | reader  | S12       |
| POST   | `/api/exemption-orders/:id/usages`              | record a usage                                                                                                                         | manager | B13       |
| PATCH  | `/api/exemption-usages/:id`                     | edit                                                                                                                                   | manager | B14       |
| DELETE | `/api/exemption-usages/:id`                     | soft delete (Undo)                                                                                                                     | manager | B14       |
| POST   | `/api/exemption-usages/:id/restore`             | Undo within the undo window                                                                                                            | manager | B14       |
| GET    | `/api/exemption-allowances`                     | allowance per tax year                                                                                                                 | user    | S09, B12  |

These paths replace the groundwork's `/exemptions/:year` and `/exemptions/usages` routes, which also collided with each other.

**Required cross-household tests** for every E2 read (in addition to the usual test from a household the user is not a member of). User U is a member of shared household B; the holder belongs to the private household of manager M, who is also a member of B:

| Case                                                    | Expected                         |
| ------------------------------------------------------- | -------------------------------- |
| Share (B, holder) exists and B has `share_exemption` on | U reads the data through B (200) |
| No share for B                                          | 404                              |
| Share exists, B has `share_exemption` off               | 404 (also for B's admins)        |
| Any write by U (or through B) on the shared data        | 404, nothing changed             |
| Share created or removed by anyone but M                | 404                              |

### Notifications, banks, operations

| Method      | Path                                       | Purpose                                                                                                                           | Who    | Page          |
| ----------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------- |
| GET         | `/api/notifications`                       | of all the user's households; `kind` + `params`, the client renders the text                                                      | user   | S18           |
| PATCH       | `/api/notifications/:id`                   | mark as read                                                                                                                      | user   | S18           |
| POST        | `/api/notifications/read-all`              | mark all as read                                                                                                                  | user   | S18           |
| POST        | `/api/notifications/test`                  | test notification                                                                                                                 | user   | S19           |
| POST/DELETE | `/api/push/subscription`                   | Web Push (optional); `https` endpoints of allow-listed push services only                                                         | user   | S19           |
| GET         | `/api/households/:hid/banks`               | bank catalogue plus the household's own logos, with source and licence                                                            | member | S17, B09, B12 |
| GET         | `/api/households/:hid/bank-logos/:bankKey` | own logo image (`image/png`, `nosniff`)                                                                                           | member | S06, S17      |
| PUT/DELETE  | `/api/households/:hid/bank-logos/:bankKey` | upload (≤ 2 MB, PNG/JPEG/WebP, re-encoded to 128 px PNG) or remove an own logo                                                    | admin  | B27           |
| POST        | `/api/test/reset`                          | test data; only registered when `TEST_API=1` **and** not in production (the API refuses to start with both); body `{ lang, now }` | –      | E2E           |

## Example: create a booking

```http
POST /api/households/0193a0f2-…/bookings
Content-Type: application/json
X-CSRF-Token: …

{ "id": "0193a1b2-…", "goalId": "0193…", "type": "in", "amountCents": 2500, "bookingDate": "2026-11-30", "note": "" }
```

```json
201 Created
{
  "booking": { "id": "0193a1b2-…", "goalId": "0193…", "cycleNo": 2, "type": "in", "amountCents": 2500, "bookingDate": "2026-11-30", "source": "manual", "createdBy": "…", "createdAt": "2026-11-30T08:12:03Z" },
  "goal": { "id": "0193…", "savedCents": 52000, "targetCents": 54000, "reached": false },
  "events": []
}
```

`events` reports consequences the client shows: `goalReached` (sheet B08), `cycleRestarted` (toast). Error (withdrawal above the saved amount):

```json
422 Unprocessable Content
{
  "type": "/problems/validation",
  "title": "Validation failed",
  "status": 422,
  "code": "VALIDATION_FAILED",
  "errors": { "amountCents": { "code": "WITHDRAWAL_EXCEEDS_SAVED", "params": { "maxCents": 49500 } } }
}
```

## CLI

Admin commands without HTTP, run in the `api` container: `docker compose exec api node dist/cli.js <command>` ([how-to](../how-to/self-hosting/password-reset-without-mail.md)). Whoever can run a command in the container is the instance's operator; there is no further authentication. Each command prints exactly one link on stdout (notes and errors go to stderr), writes an audit event, never logs the token and writes nothing to disk. Exit codes: `0` done, `1` failed (configuration, database, unknown account), `2` wrong usage. The CLI needs `APP_URL` and the `DATABASE_*` variables, not the pepper, and refuses a database with pending migrations.

| Command                      | Effect                                                                                                                                                                                        |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invite [--email <address>]` | creates an app invitation (7 days, single use) and prints `APP_URL/invitation#token=…`; with `--email` only that address can use it; warns on stderr if the registration mode is not `invite` |
| `reset-link <email>`         | creates a password reset link (24 hours, single use) for the account and prints `APP_URL/reset-password#token=…`; the account's older unused link stops working                               |
| `help`                       | usage                                                                                                                                                                                         |

## Error codes

`ErrorCode` in `packages/shared` holds the codes that exist (`VALIDATION_FAILED`, `NOT_FOUND`, `UNAUTHENTICATED`, `CSRF_INVALID`, `RATE_LIMITED`, `FORBIDDEN`, `INVALID_CREDENTIALS`, `SETUP_ALREADY_COMPLETED`, `REGISTRATION_CLOSED`, `INVITATION_INVALID`, `INVITATION_EMAIL_MISMATCH`, `EMAIL_TAKEN`, `RESET_TOKEN_INVALID`, `LAST_ADMIN`, `ALREADY_MEMBER`); the web app has a German and an English text for each. Field error codes are the class-validator constraint in upper snake case (`IS_EMAIL`, `MAX_LENGTH`, `UNKNOWN_FIELD` …) or one of the service's own: `PASSWORD_TOO_SHORT`, `PASSWORD_TOO_LONG`, `PASSWORD_TOO_COMMON`, `CURRENT_PASSWORD_INCORRECT`, `HOUSEHOLD_NAME_TAKEN`, `MAIL_DISABLED`. Codes named in this document but not yet in `ErrorCode` (`ACCOUNT_HAS_GOALS`, `WITHDRAWAL_EXCEEDS_SAVED` …) are added with the endpoint that returns them, together with their German and English texts.

## Open

- Validation library (class-validator or Zod with a Nest adapter): [ADR 0017](../adr/0017-api-conventions.md).
- Whether B16 also offers a PDF of the annual report, and whether the `?format=text` report stays: decided with the exemption screens (E2).
- Data portability export of everything a user can see (`GET /api/me/export`): proposed by the review, not yet planned.
