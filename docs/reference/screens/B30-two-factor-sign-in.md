# B30 · Two-factor sign-in

New sheet (2026-12-14), not in the prototype. Decision: [ADR 0024](../../adr/0024-mfa-for-local-sign-in.md).

Sheet (Pane `pn-sheet`, declarative, as [B29](B29-set-up-two-factor-sign-in.md)). The three actions of the overview sit in `.pn-sheet-actions`, stacked, all `lg block`; afterwards only the primary action does, as in B29. “Use a recovery code” (`plain`) follows directly below the code field.

## Purpose

Look after the second factor: new recovery codes, another authenticator app, or turning it off.

## Content

- Two rows (`pn-list-row`): “On since” with the date as the value (icon `shield`; with the year unless it is the current one) and “{n} recovery codes left” (icon `key`).
- 2 or fewer codes left: the row of the codes itself warns, there is no banner. Its subtitle is “Create new ones before you need them.” in `warning`, its icon tile has `iconColor="warning"`. Without any code the title is “No recovery codes left”.
- Policy `required`: one line “This FinTrack requires two-factor sign-in, so you cannot turn it off.” instead of “Turn off”.

## Actions

- New recovery codes (`tinted`) → password and code → the new codes as in B29, step 3
- Replace authenticator (`tinted`) → password and code → key and QR code as in B29, step 2 → toast “Authenticator app replaced.”
- Turn off (`destructive`) → password and code, sent with a `destructive` button too → confirmation “Turn off two-factor sign-in?” (`PnDialog.confirm()`, `kind: 'destructive'`) → toast “Two-factor sign-in is off.”

## Rules

- Each of the three asks for the current password **and** a code: of the authenticator app, or a recovery code with “Use a recovery code”. The code for the new authenticator is always one of the app.
- New recovery codes replace the old ones at once; the last step closes only with “I have saved the codes”, as in B29.
- Replacing: the old authenticator works until the first right code of the new one. Then this session is replaced (new CSRF token) and every other device is signed out; the recovery codes stay.
- “Back” (`plain lg block`, at the end of the content) returns to the overview and drops what was typed; the recovery codes have no Back.
- A recovery code that was used here is gone, also when the next step is left: the number is read again. It is also read when the sheet opens, because signing in again ([D02](D02-dialog-sign-in-again.md)) can use one up; until the answer is here, and if reading fails, the known number stays.
- An empty password is not sent, because the API would count it as a wrong one: “Fill in this field.” at the field, with the focus and announced at every try, as an empty code is (“Enter the code.”).
- Errors: wrong password or code at the field; `429` with the waiting time, for an app code with the hint to a recovery code; `409 MFA_NOT_ENABLED` (turned off in another tab): the sheet closes with the text of the error as a toast, S15 reads the state again; `403` on turning off (the policy changed meanwhile): the state is read again and the line above explains it.
- Offline: the state is readable, the actions are disabled with the offline line ([ADR 0014](../../adr/0014-offline-read-only.md)); session expired: [D02](D02-dialog-sign-in-again.md) (E5).

## Data

- `GET /api/me/mfa` → `{ enabled, enabledAt, recoveryCodesLeft, policy }`
- `POST /api/me/mfa/recovery-codes`, `POST /api/me/mfa/replacement` and `POST /api/me/mfa/turn-off` (`{ currentPassword, code }`)
- `POST /api/me/mfa/replacement/confirm` (`{ code }`), then a new CSRF token

Endpoints and fields: [API](../api.md).

## Pane components

Pane 0.3.0: as [B29](B29-set-up-two-factor-sign-in.md), plus `pn-list` / `pn-list-row`.

**Pane candidates:** the icons `shield` (two-factor sign-in) and `key` (recovery codes), which FinTrack registers itself (`core/icons/fintrack-icons.ts`).

## Implementation status (two-factor sign-in, 2026-12-14)

- Built in `features/mfa/manage-sheet.ts` (overview in `overview-step.ts`, password and code in `proof-step.ts`).
