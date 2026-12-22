# A06 · Enter code

New page (2026-12-14), not in the prototype. Decision: [ADR 0024](../../adr/0024-mfa-for-local-sign-in.md).

|                  |                                                                                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Route (proposal) | `/login/code`                                                                                                                                  |
| Navigation       | After A03 when sign-in answers `mfaRequired`. Sub-page of A03 with Back (to the password). Opened any other way, or reloaded, it leads to A03. |

## Purpose

Finish the sign-in of an account with two-factor sign-in: a code of the authenticator app, or a recovery code.

## Layout

- Title “Enter code”, one sentence: “Enter the code your authenticator app shows for FinTrack.” With a recovery code: “Enter one of your recovery codes. Each one works once.”
- One field, “6-digit code” or “Recovery code”.
- Primary action “Sign in” (`filled lg block`), below it “Use a recovery code” (`plain lg block`), which switches the same field and is then called “Use the authenticator app”.

## Actions

- Sign in → the last active household, S01; with an invitation that waits ([A05](A05-accept-invitation.md)) back to it
- Use a recovery code / Use the authenticator app → the field changes, is emptied and gets the focus
- Back → A03; the sign-in that was started is dropped here

## Rules

- The field has `autocomplete="one-time-code"` and a numeric keyboard for the app's code, a text keyboard and `autocomplete="off"` for a recovery code. It has the focus when the page opens. There is **no automatic submit**: the user presses “Sign in” or Enter. An empty field is not sent (“Enter the code.”), because the API would count it as a wrong code; a screen reader hears this every time “Sign in” is pressed.
- The code goes into one field, not six boxes: pasting, password managers and screen readers work.
- A wrong, used or expired code looks the same: field error “The code is wrong, has expired or was already used.”; the field keeps the focus and its text.
- `429`: a `warning` banner above the field, “Too many attempts” with the waiting time (“Try again in 15 minutes.”), in hours when it is long (the codes of the app have a daily limit). For a code of the app it adds “A recovery code may still work.”: recovery codes do not count for the limit of the account, only for the one of the address. Field and actions stay usable. The same banner (`ft-mfa-limited`, `features/mfa/limited-banner.ts`) stands above the fields of every step that asks for a password or a code of the second factor: A07, B26, B29, B30, B34, B38 and D02.
- The sign-in waits for 10 minutes and 5 codes. Afterwards (`401 MFA_SIGN_IN_EXPIRED`) A03 opens, says “The sign-in has expired. Sign in again.” and has the e-mail address filled in.
- That a code is needed is known in memory only, the code itself in this page only: nothing in storage, the address or the history. A reload leads to A03.
- Offline: “You are offline. You need an internet connection to sign in.”, the primary action is disabled.

## Data

- `POST /api/auth/mfa/verify` (`{ code }`) → `{ status }`, then a new CSRF token and `GET /api/auth/me`

Endpoints and fields: [API](../api.md).

## States

Loading, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-code-field` for the code of the app (digits only, also from a pasted “123 456”, leading zeros kept, `inputmode="numeric"`, `autocomplete="one-time-code"`, its error announced while it has the focus; `(completed)` is not used, as nothing is sent by itself), `pn-text-field` for a recovery code, `button[pnButton]`, `pn-banner`.

## Implementation status (two-factor sign-in, 2026-12-14)

- Built in `features/auth/enter-code-page.ts` with `ft-mfa-code-field` (`features/mfa/code-field.ts`), which switches between `pn-code-field` and the `pn-text-field` for a recovery code (Pane 0.3.0, 2026-12-15). `SessionService.pendingStep` holds the step in memory; `pendingStepGuard` leads to A03 without one.
- The API has no request that drops a pending sign-in: Back forgets it in the app, and the server ends it after 10 minutes or 5 codes.
