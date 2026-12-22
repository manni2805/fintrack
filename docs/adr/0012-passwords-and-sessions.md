# 0012 – Passwords, sessions, CSRF and one-time tokens (ASVS L2)

- Status: accepted, amended by [ADR 0030](0030-instance-administration.md) (which actions of the administrator need the password)
- Date: 2026-12-08
- Deciders: Claude Code (security decisions delegated by the owner on 2026-12-07)

## Context and problem statement

FinTrack holds financial data of several people and targets OWASP ASVS 5.0 Level 2. It signs in with e-mail and password (no OIDC or passkeys in v1); since 2026-12-14 optionally with a second factor, see [ADR 0024](0024-mfa-for-local-sign-in.md). How are passwords stored, how do sessions work, and how are CSRF and one-time links protected?

## Considered options

- Password hashing: bcrypt, scrypt, Argon2id
- Sessions: stateless JWT in a cookie or `localStorage`; opaque random token with a server-side session row
- CSRF: `SameSite` only; double-submit cookie; synchronizer token plus origin checks

## Decision outcome

**Passwords**

- Argon2id with a random 16-byte salt per hash. Parameters at least the OWASP minimum (memory 19 MiB, t = 2, p = 1), tuned upwards on the target hardware as long as a sign-in stays fast (target below about 500 ms); the parameters are stored in the encoded hash.
- A **pepper** from `PEPPER` or `PEPPER_FILE` (Docker secret) is passed as Argon2's `secret`. It is never stored in the database. `app_user.password_pepper_id` records which pepper produced the hash; on the next successful sign-in a hash with an old pepper or old parameters is rehashed.
- **Pepper rotation** uses these variables:

  | Variable                                   | Meaning                                                                |
  | ------------------------------------------ | ---------------------------------------------------------------------- |
  | `PEPPER` / `PEPPER_FILE`                   | the current pepper (required)                                          |
  | `PEPPER_ID`                                | id of the current pepper, default `1`; written to `password_pepper_id` |
  | `PEPPER_PREVIOUS` / `PEPPER_PREVIOUS_FILE` | the previous pepper; optional, only during a rotation                  |
  | `PEPPER_PREVIOUS_ID`                       | id of the previous pepper; required when a previous pepper is set      |

  To rotate, the self-hoster moves the current pepper to `PEPPER_PREVIOUS*`, sets a new `PEPPER` and a higher `PEPPER_ID`. Hashes are rehashed on sign-in; once no hash uses the previous id (or after a chosen period, after which those users reset their password), the previous variables are removed. Users whose hash references an id that is neither current nor previous cannot sign in and need a password reset; the API logs their number at start.

- Length 12–128 characters, any Unicode, paste allowed, no composition rules; checked against a bundled list of common passwords (no external call). A strength hint is optional.

**Sessions**

- On sign-in the server creates a 256-bit random token and stores only its SHA-256 (`user_session.token_hash`). The cookie is `__Host-fintrack_session` with `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`.
- A new session (new token) on sign-in, after a password change or reset and after role changes; a client-supplied token is never adopted. Sign-out deletes the row.
- The session list (S15) identifies sessions by `user_session.public_id`, a random UUID; the internal id and the token hash are never sent.
- Lifetime: 14 days idle, 30 days absolute (`idle_expires_at`, `absolute_expires_at`). A password change or reset ends all other sessions. Sensitive actions (password or e-mail change, account deletion, export of all data) need the current password. Of the administrator's actions four need it: creating a reset link, removing a second factor, deleting an account and transferring the role, with a second factor also a code ([ADR 0030](0030-instance-administration.md)).

**CSRF**

- Synchronizer token: every session row (including an anonymous pre-session used for sign-in, sign-up, setup and reset forms) holds a random CSRF token, stored as a hash. The web app reads it from `GET /api/auth/csrf` and sends it in `X-CSRF-Token` on every state-changing request. The token rotates with the session.
- In addition every non-GET request must have an `Origin` equal to `APP_URL`'s origin and `Sec-Fetch-Site: same-origin` when the browser sends it.
- `GET` requests have no side effects, with **one deliberate exception**: `GET /api/auth/csrf` creates an anonymous pre-session (a `user_session` row without user) when there is none, so that sign-in, sign-up, setup and reset forms have a CSRF token. It is rate-limited and changes no user data; the pre-session expires after 2 hours.

**Reset and invitation tokens**

- At least 128 bits of randomness, stored only as SHA-256, single use, short-lived (password reset 30 minutes, reset links created by an admin or the CLI 24 hours, invitations 7 days). A new reset request invalidates older ones.
- Carried in the URL **fragment** (`/reset-password#token=…`, `/invitation#token=…`) and submitted in the request body, so it never reaches server logs or `Referer`. The pages set `Referrer-Policy: no-referrer`.
- Links are built from `APP_URL`, never from the `Host` header.

**Rate limits and uniform responses**

- Per IP and per account: sign-in, sign-up, setup, forgot and reset password, invitation create and accept, password change, account deletion, export, test notification. Sign-in uses a progressive delay instead of a hard lock (no account denial of service). Counters live in PostgreSQL (no Redis in the stack). `GET /api/health` is exempt: it is polled by Docker and proxies and must never touch the database ([ADR 0015](0015-public-health-endpoint.md)).
- **Client IP:** the API trusts exactly **one** proxy hop – the `web` container – and takes the client IP from the `X-Forwarded-For` header `web` sets. `web` (nginx) derives the client IP with the `real_ip` module from a configurable list of trusted reverse-proxy addresses, `TRUSTED_PROXIES` (comma-separated CIDR list; `set_real_ip_from` per entry, `real_ip_recursive on`). Empty means the direct peer is the client. `web` overwrites `X-Forwarded-For` with that single address instead of appending, so a client cannot inject addresses. Implemented in the infrastructure pull request.
- Responses do not reveal whether an account exists: one message for wrong credentials, the same confirmation for any e-mail on "forgot password", similar timing (a dummy hash for unknown users).
- Every security event is written to the audit log (`audit_event`), without passwords, tokens or amounts.

### Implementation (authentication API, part 1, 2026-12-08)

Setup, sign-in, sessions, CSRF, rate limits and audit are built; sign-up, invitations, password reset and change, and the session list follow. Details within the decision above:

- **Argon2id** with `@node-rs/argon2` (MIT, prebuilt binaries incl. Linux musl, no install script): 64 MiB, t = 3, p = 1, 32-byte output, 16-byte salt from the library, the pepper as `secret`. Measured (median of 7, Intel i5-11300H laptop): 19 MiB/t = 2 9–12 ms, 64 MiB/t = 3 114 ms on Windows and 68 ms in the Alpine image, 128 MiB/t = 3 146–166 ms, 256 MiB/t = 2 220–270 ms. 64 MiB/t = 3 leaves a factor of about four before the 500 ms target on slower home-lab hardware; Node's 4 libuv threads cap a burst of sign-ins at 256 MiB. Changed parameters rehash on the next sign-in. The table is kept next to the parameters in `password-hasher.ts`.
- Passwords are normalised to NFC before hashing and before the length check; length counts code points (12–128). The DTO accepts up to 512 characters so that an overlong password gets the field error `PASSWORD_TOO_LONG` instead of a generic one.
- **Common passwords:** compared case-insensitively after NFC against `apps/api/data/common-passwords.txt` (one per line, `#` comments), copied into the image. The list (owner approval of 2026-12-09) holds about 1,600 entries from SecLists (MIT): the xato-net 100k list, the NCSC 100k list and the German top-10k list, filtered to entries the policy could otherwise accept (12–128 code points, no control characters, no `@`), lower case and NFC. Shorter common passwords need no entry: the length rule refuses them anyway. The file header names the commit and the filter; the API still logs a warning at start if the file is empty. Field error `PASSWORD_TOO_COMMON`.
- `PEPPER_ID` and `PEPPER_PREVIOUS_ID` are limited to 1–32767, the range of the `smallint` column `password_pepper_id`. Unknown e-mail addresses and hashes of an unknown pepper are verified against a dummy hash, so all failures take the same time and answer the same `401 INVALID_CREDENTIALS`.
- **Sessions:** the cookie's `Expires` is the absolute expiry; `idle_expires_at` moves with `last_seen_at`, written at most once a minute, and never beyond `absolute_expires_at`. A pre-session lives 2 hours (idle and absolute). Expired sessions are deleted when presented and by an hourly timer in the API process (`cleanup.security` until pg-boss arrives). The session lookup is lazy and cached per request, so `GET /api/health` never reaches the database.
- **CSRF token:** derived from the session token as `HMAC-SHA256(session token, "fintrack csrf token v1")`, base64url; only its SHA-256 is stored in `csrf_token_hash` and compared in constant time. Without the cookie it cannot be computed, so it is as secret as the session; `GET /api/auth/csrf` can return the same token to every tab of a session, and a new session means a new token. Exempt from the check are only `GET`/`HEAD` and `/api/health`; `OPTIONS` is checked (the app needs no CORS preflights).
- **Guard order:** global rate limit → session guard (`401 UNAUTHENTICATED` for every route not marked public) → origin and CSRF check (`403 CSRF_INVALID`). Public routes so far: health, config, setup, `GET /api/auth/csrf`, sign-in; since part 2 also sign-up, invitation preview and password reset.
- **Rate limits** (counters in `rate_limit_counter`, fixed windows, key = SHA-256 of limiter name and subject; an IPv6 client counts as its /64): new pre-sessions 30 per 15 minutes per address, and none at all for a request known to come from another site (`Sec-Fetch-Site` or `Origin`), so another site cannot use up a visitor's limit; sign-in 20 per 15 minutes per address, then 5 per minute and 10 per 15 minutes per account **and address**, and 100 per hour per account from all addresses; setup 10 per 15 minutes per address. The tiers per account and address are the progressive delay: every attempt counts, success clears them, and the wait never exceeds the end of the exceeded window – no lock an admin must lift. Because they are bound to the address, an attacker slows down only their own attempts; the owner signing in from elsewhere is not affected. The hourly limit per account bounds distributed guessing; one address can make at most 4 × 20 = 80 attempts an hour and can never reach it. Remaining risk: an attacker with many addresses can exhaust it and keep the account blocked for the rest of the hour; exempting known devices is the option if that becomes a problem. `429 RATE_LIMITED` with `Retry-After`, the same body for known and unknown accounts. The table is in the [API reference](../reference/api.md#rate-limits).
- **Audit events:** `setup.completed`, `auth.signIn.succeeded`, `auth.signIn.failed` (reason, address; the account as target when it exists, never the address typed), `auth.signOut`, `auth.password.rehashed`, `rateLimit.exceeded` (once per window and key).

### Implementation (authentication API, part 2, 2026-12-10)

Sign-up, app invitations, password reset by link, password change, the session list, preferences and the CLI are built. Account deletion followed on 2026-12-14 ([below](#implementation-account-deletion-2026-12-14)). Reset by mail and household invitations by e-mail followed on 2026-12-12 ([ADR 0001](0001-optional-smtp-mail.md#implementation-notes-2026-12-12-mail-slice): answer before the lookup for equal timing, 30-minute links, 3 requests per hour per address and 10 per 15 minutes per client address). Details within the decision above:

- **Link tokens** (app invitations, reset links): 256 bits from `randomBytes`, base64url (43 characters), only SHA-256 stored, carried in the URL fragment of a link built from `APP_URL`. Single use by a conditional `UPDATE … WHERE used_at IS NULL` (resp. `accepted_at`) inside the transaction that acts on it: of two concurrent requests with the same token exactly one wins, the other gets the same answer as for an unknown token. Unknown, expired, used and replaced tokens answer alike (`404 INVITATION_INVALID`, `404 RESET_TOKEN_INVALID`).
- **Reset links** live 24 hours when the admin or the CLI creates them and 30 minutes when requested by mail; one unused link per account and origin class – requested by mail (`self`) or issued by the admin or the CLI; a new link replaces the older one of its class only (owner decision on PR 25), and a password change or a reset with either link removes all unused links; the hourly clean-up deletes expired links. A reset checks the token before the password policy (a refused password keeps the link usable), stores the hash with the current pepper – so it also recovers an account whose pepper was lost – and ends **every** session of the account; nobody is signed in afterwards.
- **Password change** needs the current password even in a fresh session. A wrong one is the field error `CURRENT_PASSWORD_INCORRECT` (B25 shows it at the field), reported together with the policy errors of the new password, and audited. Success ends every other session, deletes an unused reset link and replaces the current session (new cookie and CSRF token).
- **Sign-up** checks, in this order: rate limit, registration mode and invitation, password policy, then whether the address is taken (`409 EMAIL_TAKEN`, as A02 asks). So a visitor without a way to sign up never learns whether an address is registered; with one, the answer is rate-limited. A lost race on the unique e-mail also answers `409`. The account, its private household, membership and preferences, the used invitation, the audit events and the new session are one transaction.
- **Session details:** signed-in sessions store the `User-Agent` with control and format characters removed, whitespace collapsed and cut to 200 code points (enough for every current browser string, bounded against abuse), and `reauthenticated_at` when the password was typed (sign-in, setup, sign-up, password change) – the basis for asking for the password again before sensitive actions later. Pre-sessions store neither. The session list shows unexpired signed-in sessions by `public_id`; ending another user's session answers `404` like an unknown id.
- **Rate limits** added: sign-up 10 and invitation preview 30 per 15 minutes per address; reset 10 per 15 minutes per address; password change 20 per 15 minutes per address and 5 per 15 minutes per account (success clears the account counter); ending sessions 30 per 15 minutes per account. Deviation from "per IP and per account" above: sign-up and reset have no per-account limit – a sign-up creates the account, and a reset knows the account only from a valid token, which cannot be guessed; a per-account counter would add nothing an attacker could not already bypass.
- **CLI** (`node dist/cli.js` in the `api` image, [ADR 0001](0001-optional-smtp-mail.md)): `invite [--email]` and `reset-link <email>`. Access to the container is the authentication. A command prints exactly one link on stdout, never logs it, audits the creation (`invitation.app.created`, `auth.password.resetLinkCreated`, no actor) and needs only `APP_URL` and `DATABASE_*` – not the pepper.
- **Audit events** added: `auth.signUp` (how: open or app invitation), `invitation.app.created`, `auth.password.resetLinkCreated`, `auth.password.reset`, `auth.password.changed`, `auth.password.changeFailed`, `auth.session.ended`, `auth.session.endedOthers`. Meta holds the address, the origin of a link and counts – never a token or an e-mail address.

### Implementation (account deletion, 2026-12-14)

- `POST /api/auth/account/deletion` needs the current password and, with a second factor, a code, with the rules of turning the factor off ([ADR 0024](0024-mfa-for-local-sign-in.md)). It is a `POST`, because a body on `DELETE` has no defined meaning. An account without a password cannot be deleted this way yet.
- It shares the limits of the current password and of the codes with the password change and the changes of the second factor, so it gives nobody additional attempts.
- The checks run before the locks of the deletion are taken. Once they are held, the session and the password are checked again and the code is used up in the same transaction: a password change or a sign-out everywhere else that came first wins.
- The administrator is refused (`409 LAST_INSTANCE_ADMIN`) and has to pass the role on first ([ADR 0030](0030-instance-administration.md)). The instance setup stays closed in any case: it opens only while no user exists **and** it never ran ([ADR 0010](0010-instance-setup-and-registration-mode.md)).
- **Finished invitations** (accepted, revoked or expired) are deleted 30 days after they ended, because they hold the address they were bound to; those of a deleted account at once.
- **Audit events** added: `auth.account.deleted` and `auth.account.deletionFailed`, both without an actor and with the user id as target. What remains in the database afterwards: [data model](../reference/data-model.md#account-deletion).

### Implementation (web app, 2026-12-10)

- The CSRF token lives in the web app's memory only (never `localStorage` or `sessionStorage`); it is fetched again after setup, sign-up, sign-in and password change, because the session rotates.
- After `403 CSRF_INVALID` (e.g. a pre-session that expired while a sign-in form stood open) the app fetches a new token and sends the request **once** more – the server refused it before doing anything. For a signed-in user it first asks `GET /api/auth/me`: only if the cookie still belongs to the same user (or to nobody, which then leads to the re-login dialog) is the request repeated; if another user signed in in a second tab, the request is dropped and the start page opens, so input never lands in another account.
- `401 UNAUTHENTICATED` of a signed-in user holds the request and opens the re-login dialog (E5, ADR 0005); after the same user signed in again, the request is sent again, otherwise it fails and the input is dropped.
- Reset and invitation tokens are read from the URL fragment, removed from the address bar with `history.replaceState` and sent only in the request body.

### Consequences

- Good: stolen database rows reveal neither passwords (pepper) nor usable session or reset tokens (hashes only).
- Good: no tokens in `localStorage`, nothing readable by injected scripts.
- Bad: a lost pepper invalidates every password; the backup guide must cover it.
- Bad: a server-side session lookup on every request (an indexed primary-key read).

## More information

- [ADR 0024](0024-mfa-for-local-sign-in.md) adds the second factor: the pending sign-in between password and code, accounts without a password, `AUTH_LOCAL_MFA`. Sign-in, sign-up and setup answer `200` with a status since then.
- Runtime: [sign-in](../architecture/06-runtime.md#sign-in-with-session-and-csrf), data model: [identity](../reference/data-model.md#identity-and-sessions), API: [authentication](../reference/api.md#authentication-and-account)
- OWASP Password Storage Cheat Sheet; ASVS 5.0 chapters on authentication, session management and web frontend security
