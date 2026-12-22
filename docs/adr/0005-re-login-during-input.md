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
- A request that cannot be undone is the exception: it is not sent again ([below](#exception-requests-that-cannot-be-undone)).
- A 401 on a read (navigation) shows the same dialog without a replay. Login rate limits apply; the dialog shows the waiting time on 429.

### Consequences

- Good: no lost input, no financial data at rest on the device.
- Bad: a page reload while the dialog is open loses the input (accepted).

### Exception: requests that cannot be undone

Added on 2026-12-15 for deleting the user account ([B26](../reference/screens/B26-delete-account.md)), and on 2026-12-17 for dissolving and for leaving a household ([S13](../reference/screens/S13-household.md)). Leaving counts even if others are in the household: they may have left in the meantime, and then the household is deleted with its last member.

Signing in again proves who sits there, not that they still want to delete the account, or to leave or dissolve the household: the dialog asks for a password to keep an input, it does not name the deletion, and time may have passed. So D02 opens as for every other request, but afterwards the request is not repeated. The sheet of B26 is still open and says in one sentence that the user is signed in again and that the account is not deleted yet; the user presses the button again. The password stays in the memory of the form as before. A one-time code is cleared, because the sign-in may have used it up. On S13 a toast says that the user is signed in again and still a member, or, if the household would have been deleted, that it still exists; the action starts again in the menu, with its question.

The administrator's actions on other accounts and the transfer of the role ([ADR 0030](0030-instance-administration.md)) are not repeated either.

In the web app the request carries the context token `NO_REPLAY`: the interceptor opens the dialog, and the caller gets the `401` once the same user is signed in. Requests that only save an input keep the rule above. So does deleting a money account or a savings goal, which is one record and not everything a person or a household has entered.

## More information

- Runtime view: [arc42 §6](../architecture/06-runtime.md), diagram [`runtime-relogin.d2`](../diagrams/runtime-relogin.d2)
- Screens: [states → Session expired](../reference/screens/states.md#errors), [D02](../reference/screens/D02-dialog-sign-in-again.md)
