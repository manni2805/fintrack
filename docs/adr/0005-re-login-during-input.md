# 0005 – E5: Re-login dialog when the session expires during input

- Status: accepted
- Date: 2026-12-07
- Deciders: the owner

## Context and problem statement

Sessions expire after 14 days without use or 30 days in total ([ADR 0012](0012-passwords-and-sessions.md)). When that happens while a sheet with a form is open, the save fails with 401. The groundwork sent the user back to sign-in and lost the input. How do we keep the input without storing financial data on the device?

## Considered options

1. Redirect to sign-in, input lost
2. Store the draft in `localStorage` or IndexedDB and restore it after sign-in
3. Re-login dialog over the form, input kept in memory only

## Decision outcome

Chosen option: "re-login dialog over the form", because it keeps the input without writing it anywhere.

- On 401 the app opens dialog D02 (`alertdialog`) over the sheet: e-mail pre-filled and read-only, password, "Sign in" and "Discard".
- The input stays in component memory only – never in `localStorage`, IndexedDB or the service-worker cache.
- After sign-in the app fetches a new CSRF token and sends the original request again with the same client-generated ID (idempotent, [ADR 0017](0017-api-conventions.md)).
- If a **different** user signs in (the user id differs), the input is discarded, all caches are cleared and the app opens S01.
- A 401 on a read (navigation) shows the same dialog without a replay. Login rate limits apply; the dialog shows the waiting time on 429.

### Consequences

- Good: no lost input, no financial data at rest on the device.
- Bad: a page reload while the dialog is open loses the input (accepted).

## More information

- Runtime view: [arc42 §6](../architecture/06-runtime.md), diagram [`runtime-relogin.d2`](../diagrams/runtime-relogin.d2)
- Screens: [states → Session expired](../reference/screens/states.md#errors), [D02](../reference/screens/D02-dialog-sign-in-again.md)
