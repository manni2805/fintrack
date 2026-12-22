# B26 · Delete user account

Source: screen catalogue → B26 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Delete your own user account.

## Content

- Text “This can’t be undone. If you delete your user account, this happens:” with a list: your private household is deleted with everything in it; if you are the only manager of a shared household, its longest-standing member takes over; what you entered in shared households stays there, and your bookings show “Deleted user” (German “Gelöschte Person”); savings rates in shared households keep running; a shared household with no other member is deleted – the ones that concerns now are named, each in the quotation marks of the language, because a name can read like a sentence
- “Enter your current password to delete your user account.” and the password
- With a second factor also a code of the authenticator app or a recovery code, as in [B30](B30-two-factor-sign-in.md)

**For the administrator** instead of all this: `pn-banner tone="info"` “You are the administrator” – “Transfer the role to another person first. Then you can delete your user account.” and “Open administration” (`filled`, `lg block`) → [S30](S30-administration.md), where the role is transferred ([B38](B38-transfer-administrator.md)). Nothing is asked and no request is sent.

## Action

Primary action: “Delete user account” (`variant="destructive"`, `lg block`; Pane never uses a filled red button).

- “Keep user account” (`plain`, `lg block`), below it at the bottom edge; disabled while the deletion runs, as it could no longer stop it.

## Rules

- Cannot be undone. All sessions, tokens, notifications and push subscriptions are deleted, and the private household with all tax exemption data the user manages (persons, holders, years, orders, usages, shares). Persons in other users’ households linked to the user stay without a linked user (E2).
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; a failure at no field: `pn-banner tone="danger"` above the buttons, input is kept, without the title “Not saved”, because nothing is saved here and after a lost answer nobody knows; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).
- An empty password is not sent, because the API would count it as a wrong one: “Fill in this field.” at the field, with the focus and announced at every try; an empty code is treated the same way (“Enter the code.”), and if both are missing, the focus goes to the password.
- Focus: the sheet opens without moving the focus to the password, because the list comes first. After a failed submit it goes to the first field with an error, otherwise back to “Delete user account”.
- **Afterwards** the session ends here without another request: user, offline cache, open sheets and a D02 that another request has opened are gone. [A03](A03-sign-in.md) opens with “Your user account is deleted.”
- **Session expired (E5):** D02 opens, but the deletion is not sent again afterwards, because it cannot be undone ([ADR 0005](../../adr/0005-re-login-during-input.md#exception-requests-that-cannot-be-undone)). After the same user has signed in, the sheet is still open and says “You’re signed in again, but your user account isn’t deleted yet.”; the user presses “Delete user account” again. The password stays in the field (in memory only, as before), the code is cleared, because D02 may have used it up, and its field gets the focus. Nothing is ever sent for somebody else who signs in, also not after a user change in another tab.
- **Lost answer** (no connection after sending, or the error page of a proxy): the account may be gone. The deletion is never sent again by itself; `GET /api/auth/me` tells whether the session, which goes with the account, still exists.
  - It does: “No answer from FinTrack. Your user account isn’t deleted yet. Try again.”
  - It does not (`401`): A03 opens with “Your user account has probably been deleted. The confirmation didn’t arrive. If you can still sign in, it still exists.”
  - No answer again: “No answer from FinTrack. Your user account may already be deleted. Check your connection and try again.”
  - Until the API has answered a deletion, every further try asks for the session first, and a missing one leads to A03 instead of D02.

- The administrator cannot delete the account (`409 LAST_INSTANCE_ADMIN`) before the role has gone to somebody else ([ADR 0030](../../adr/0030-instance-administration.md)). If the app did not know of the role yet, the answer brings the same banner, and “Open administration” reads the user again first.
- The same address can sign up again as a new user.

## Data

- `POST /api/auth/account/deletion` with `{ currentPassword, code? }` → `204` ([API reference](../api.md#deleting-the-account)). Field errors `currentPassword: CURRENT_PASSWORD_INCORRECT` and, once the password is right, `code: MFA_CODE_INVALID`; `429` with the limits of the password change.
- `GET /api/me/mfa` says whether a code is needed. S15 has read it, the sheet reads it again; if it is still wrong, the API asks for the code (`code: IS_STRING`, not counted as an attempt) and the field appears.
- `GET /api/households` has the member counts for the names. Whether somebody else is a manager it does not say, so that line of the list stays general. Without an answer the list has no names.
- `user.isInstanceAdmin` of `GET /api/auth/me` decides what the sheet shows; the `409` stays as the protection on the server.

## Implementation status

- What the administrator sees: `features/profile/administrator-notice.ts`, since 2026-12-22.
- API since 2026-12-14, the sheet since 2026-12-15: `features/profile/delete-account-sheet.ts`, with password and code from `features/mfa/proof-step.ts`; the request and what follows from it are in `features/profile/account-deletion.ts`.
- Notifications, push subscriptions and tax exemption data do not exist yet, so the list does not mention them; it gets a line with the tax exemption slice. What happens to today's tables: [data model](../data-model.md#account-deletion).
- Not in the list, although the data model has it: accounts of the user in a shared household stay without an owner, and open invitations the user sent are revoked.
- The line on savings rates is there since 2026-12-17, together with the sheets that add them ([B06](B06-add-savings-rate.md), [B07](B07-edit-savings-rate.md)): they belong to the goal, not to the person, so they keep running (decided on 2026-12-15).
- The texts say “user account” (German “Benutzerkonto”) here, at the end of S15 and on A03, because “Delete account” (“Konto löschen”) is what [S07](S07-account-detail.md) calls deleting an account with money.
- The label is “Current password” as in B25 and B30, not “Password to confirm” as in the prototype.

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-text-field`, `pn-checkbox`, `pn-code-field`, `pn-banner`, `button[pnButton]` (`destructive`, `plain`).

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Delete account
- Button: Close
- Label: Password to confirm
- Field: input:password
- Label: Show password
- Field: input:checkbox
- Button: Delete account (destructive)
- Button: Keep account (plain)
