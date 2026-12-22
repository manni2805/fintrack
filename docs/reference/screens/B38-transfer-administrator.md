# B38 · Transfer administrator role

Source: design 1.2.0 of the instance administration, 21 Dec 2026 (private, not part of the repository). Decisions: [ADR 0030](../../adr/0030-instance-administration.md), [ADR 0024](../../adr/0024-mfa-for-local-sign-in.md).

Sheet (declarative `pn-sheet`), opened from [S30](S30-administration.md). Title “Transfer administrator role” in every step, actions in `.pn-sheet-actions`, `lg block`. Closed by X, swipe or a tap outside.

## Purpose

Give the role of the administrator to another person. Also the way to delete one's own user account as the administrator ([B26](B26-delete-account.md)).

## Steps

1. **Only without a second factor:** `pn-banner tone="warning"` “Set up two-factor sign-in first” – “The role can only be transferred with password and code.” and “Set up now” (`filled`), which closes this sheet and opens [B29](B29-set-up-two-factor-sign-in.md).
2. **Person:** “Who should become the administrator?” and all other users with avatar, name and address: those that can be chosen first, each by name. The others are not buttons; in place of the address they say “Deactivated” or “No two-factor sign-in”. Footer: “You can only choose active people with two-factor sign-in.” With nobody else in this FinTrack: `pn-empty-state` (`users`) “Nobody here yet” – “Invite a second person first. They need two-factor sign-in.”
3. **Proof:** the chosen person; “Confirm with your password and a code. {name} becomes administrator immediately and you lose the role.”; “Current password” with “Show password”, “6-digit code” with “Use a recovery code”.

## Actions

- “Transfer” (`destructive`) → question “Transfer administrator role?” – “Only {name} can give the role back to you.” – “Cancel” / “Transfer” (`destructive`) → the sheet closes, [S01](S01-overview.md) opens, toast “Administrator changed”, the title has the focus. Back does not lead to the administration.
- “Choose another person” (`plain`) → step 2; password and code are dropped.

## Rules

- Password and code are always needed; a recovery code counts.
- Empty fields are reported before the question. The one request goes out after it, so “Cancel” uses up no code: everything stays filled in, and the password has the focus. A wrong password or code shows at its field.
- The answer brings a new session, as after a password change. The app fetches the token and `GET /api/auth/me` again; “Administration” is gone from the menu. If that fails, the role is gone all the same. No request of the administration follows.
- The new administrator sees “Administration” after the next `GET /api/auth/me`, at the latest when they open the notification ([S18](S18-notifications.md)). There is no polling.
- **Nothing is sent again by itself**, neither after [D02](D02-dialog-sign-in-again.md) (“You’re signed in again, but the role isn’t transferred yet.”) nor after a lost answer. The code is cleared then, because it may be used up.
- **Lost answer:** `GET /api/auth/me` tells who has the role. If the new session never arrived, D02 opens first.
  - Not this user any more: it has worked, as above.
  - Still this user: “No answer from FinTrack. The role isn’t transferred yet. Try again.”
  - Somebody else has signed in in another tab: they start on [S01](S01-overview.md), as after D02, and read nothing about the transfer.
  - No answer again: “No answer from FinTrack. The role may already be transferred. Check your connection and try again.”
  - Until the API has answered a transfer, every further try asks this first.
- **The person cannot get the role any more** (`409 TRANSFER_TARGET_INVALID`): back to step 2 with “This person can’t become the administrator. Choose somebody else.” The list is read again, password and code are dropped.
- **The second factor was turned off meanwhile** (`409 MFA_NOT_ENABLED`): step 1.
- **The role is gone already** (`403`), or goes while the sheet is open: the sheet closes, S30 says “No access”.
- Closing at any step changes nothing; the next opening starts anew. If the sheet is closed while the request is on its way, the result still counts, and a toast says it, also a failure. The step of another person who was chosen by then stays as it is.
- Focus: step 1 starts at “Set up now”, step 2 at its question, step 3 at the password.
- Offline: “Transfer” is disabled with the usual line. The list is not available offline.

## Data

- `GET /api/admin/users` each time step 2 opens
- `POST /api/admin/transfer` with `{ userId, currentPassword, code }` → `204` with a new session cookie ([API](../api.md))

## Implementation status

- Built in `features/admin/transfer-sheet.ts` with `transfer-people-step.ts` and `transfer-set-up-step.ts`; the request and what follows from it are in `admin-transfer.ts`. Password and code are `features/mfa/proof-step.ts`, as in B26, B29, B30 and B34.
- The rows that cannot be chosen are static rows with `aria-disabled`, not Pane's `disabled` row: that one fades the reason as well (Pane candidate).
- If the new administrator turns off the second factor later, S30 shows its banner “Secure your user account”.

## Pane components

Pane 0.3.0: `pn-sheet`, `pn-list` / `pn-list-row`, `pn-avatar`, `pn-text-field`, `pn-checkbox`, `pn-code-field`, `pn-banner`, `pn-empty-state`, `button[pnButton]`, `PnDialog.confirm()`, `PnToast.show()`.
