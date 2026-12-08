# 0012 – Passwords, sessions, CSRF and one-time tokens (ASVS L2)

- Status: accepted
- Date: 2026-12-08
- Deciders: Claude Code (security decisions delegated by the owner on 2026-12-07)

## Context and problem statement

FinTrack holds financial data of several people and targets OWASP ASVS 5.0 Level 2. It signs in with e-mail and password (no OIDC or passkeys in v1). How are passwords stored, how do sessions work, and how are CSRF and one-time links protected?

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
- Lifetime: 14 days idle, 30 days absolute (`idle_expires_at`, `absolute_expires_at`). A password change or reset ends all other sessions. Sensitive actions (password or e-mail change, account deletion, export of all data, instance-admin actions) need the current password.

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

### Consequences

- Good: stolen database rows reveal neither passwords (pepper) nor usable session or reset tokens (hashes only).
- Good: no tokens in `localStorage`, nothing readable by injected scripts.
- Bad: a lost pepper invalidates every password; the backup guide must cover it.
- Bad: a server-side session lookup on every request (an indexed primary-key read).

## More information

- Runtime: [sign-in](../architecture/06-runtime.md#sign-in-with-session-and-csrf), data model: [identity](../reference/data-model.md#identity-and-sessions), API: [authentication](../reference/api.md#authentication-and-account)
- OWASP Password Storage Cheat Sheet; ASVS 5.0 chapters on authentication, session management and web frontend security
