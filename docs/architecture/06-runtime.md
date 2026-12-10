# 6 Runtime view

Three scenarios that show the security-relevant runtime behaviour. Everything else follows the screen descriptions.

## Sign-in with session and CSRF

![Sign-in](../diagrams/runtime-sign-in.svg)

Source: [`runtime-sign-in.d2`](../diagrams/runtime-sign-in.d2). `GET /api/auth/csrf` creates the anonymous pre-session that carries the CSRF token for the sign-in form – the one deliberate `GET` with a side effect. A successful sign-in replaces it with a new session (rotation); the web app then fetches the CSRF token bound to the new session. Before the password is checked, the attempt is counted per client address and then per account in PostgreSQL; over a limit the API answers `429` with `Retry-After` without checking the password. Success and failure are written to the audit log (without the address typed). Details: [ADR 0012](../adr/0012-passwords-and-sessions.md), limits in the [API reference](../reference/api.md#rate-limits).

## E5: re-login while a form is open

![Re-login during input](../diagrams/runtime-relogin.svg)

Source: [`runtime-relogin.d2`](../diagrams/runtime-relogin.d2). The input never leaves memory; the replay uses the same client-generated id, so a save that reached the server before the 401 is not duplicated. Details: [ADR 0005](../adr/0005-re-login-during-input.md).

## Offline read

![Offline read](../diagrams/runtime-offline-read.svg)

Source: [`runtime-offline-read.d2`](../diagrams/runtime-offline-read.d2). Only the signed-in user's cache is used, entries older than 30 days are discarded, writes and exports are disabled. Details: [ADR 0014](../adr/0014-offline-read-only.md).
