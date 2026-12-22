# B34 · Account action

Source: design 1.2.0 of the instance administration, 21 Dec 2026 (private, not part of the repository). Decisions: [ADR 0030](../../adr/0030-instance-administration.md), [ADR 0012](../../adr/0012-passwords-and-sessions.md), [ADR 0024](../../adr/0024-mfa-for-local-sign-in.md).

Sheet (declarative `pn-sheet`), opened from [S32](S32-user.md). Primary action in `.pn-sheet-actions`, `lg block`. Closed by X, swipe or a tap outside.

## Purpose

The actions on somebody else's user account that need the proof that the administrator sits here.

## Content

Each variant: the text, “Current password” with “Show password”, and with a second factor of the administrator a code or a recovery code, as in [B30](B30-two-factor-sign-in.md).

| Variant       | Title                        | Text                                                                                                                                                                                                                                                                                | Primary action                       |
| ------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Password link | Create password link         | “You get a link that lets {name} set a new password. First confirm that it’s you.”                                                                                                                                                                                                  | “Create link” (`filled`)             |
| Second factor | Reset second factor          | “First make sure the request really comes from {name}. After that the password is enough to sign in, and all devices are signed out.” With `AUTH_LOCAL_MFA=required` instead of the second sentence: “The person sets it up again at the next sign-in. All devices are signed out.” | “Reset” (`destructive`)              |
| Delete        | Delete user account and data | “The private household of {name} is deleted with all its data. Shared households stay for the others. This can’t be undone.”                                                                                                                                                        | “Delete permanently” (`destructive`) |

**The password link, once it was created:** title “Password link”; “Give the link only to {name}, ideally in person or through a secure messenger.”; the link in full (monospace, from the left), “Copy link” (`tinted block`, `copy`) → toast “Link copied”; “Valid for 24 hours and only once. FinTrack shows it only now.”; primary action “Done”. The focus goes to “Copy link”.

## Results

- Reset → the sheet closes, toast “Second factor reset”.
- Delete → the sheet closes, [S31](S31-users.md) opens without the person, toast “User account deleted”. Back does not lead to the deleted account.
- S32 reads the user again after every other action.

## Rules

- **The link lives in the memory of this sheet only.** It is forgotten when the sheet closes, also because the session has ended; the app keeps it nowhere else and writes it nowhere. If the sheet is closed before the link is there, it is not shown later. Closing without copying asks nothing: a new link can be created at any time and replaces it.
- Password and code: empty fields are not sent, errors stand at the field, the limit says how long to wait (B26, B30). Each opening starts with empty fields.
- `GET /api/me/mfa` says at each opening whether a code is needed. If the app does not know better, the API asks for it (`code: IS_STRING`, not counted as an attempt) and the field appears.
- **The account has changed meanwhile** (`409 USER_DEACTIVATED`, `USER_HAS_NO_PASSWORD`, `MFA_NOT_ENABLED`): the sheet closes, a toast says why, and S32 shows what is true. The account is gone (`404`): the sheet closes, S32 says so. The role is gone (`403`): “No access” replaces the page and the sheet.
- **Nothing is sent again by itself**, neither after [D02](D02-dialog-sign-in-again.md) (“You’re signed in again, but nothing has been changed yet.”) nor after a lost answer. The code is cleared then, because it may be used up.
- **Lost answer, link:** “There may already be a link, but it can’t be shown any more. Create a new one, then only that one works.”
- **Lost answer, second factor:** the user is read again. Without a second factor it has worked; otherwise “The second factor isn’t reset yet. Try again.”; without an answer “The second factor may already be reset.”
- **Lost answer, deletion:** the user is read again. If the account is gone, it has worked; otherwise “The user account isn’t deleted yet. Try again.”; without an answer “The user account may already be deleted.”
- Offline: the primary action is disabled, with the usual line.

## Data

- `POST /api/admin/users/:userId/password-reset-link` → `201 { link, expiresAt }`, `…/mfa-reset` and `…/deletion` → `204`, each with `{ currentPassword, code? }` ([API](../api.md)). The person gets a notification about link and reset ([S18](S18-notifications.md)).

## Implementation status

- Built in `features/admin/account-action-sheet.ts` and `link-step.ts` (the finished link, also in [B35](B35-create-invitation.md)); password and code are `features/mfa/proof-step.ts`, as in B26, B29 and B30.
- An error at no field stands above the button without the title “Not saved” and without “Retry”, as in the other sheets with this step: the button right below it does the same.

## Pane components

Pane 0.3.0: `pn-sheet`, `pn-text-field`, `pn-checkbox`, `pn-code-field`, `pn-card`, `button[pnButton]`, `pn-banner`, `PnToast.show()`.
