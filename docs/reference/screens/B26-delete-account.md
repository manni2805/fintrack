# B26 · Delete account

Source: screen catalogue → B26 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Delete your own account.

## Content

- Text “If you delete your account, this happens:” with a list: your private household and its data are deleted; in shared households the manager role passes to the longest-standing member; your bookings there remain as “Deleted user”; a shared household of which you are the last member is deleted
- Password to confirm
- With a second factor also a code of the authenticator app or a recovery code, as in [B30](B30-two-factor-sign-in.md)

## Action

Primary action: “Delete account” (`variant="destructive"`, `lg block`; Pane never uses a filled red button).

- “Keep account” (`plain`, `lg block`).

## Rules

- Cannot be undone. All sessions, tokens, notifications and push subscriptions are deleted, and the private household with all tax exemption data the user manages (persons, holders, years, orders, usages, shares). Persons in other users’ households linked to the user stay without a linked user (E2).
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

- The only instance admin cannot delete the account (`409 LAST_INSTANCE_ADMIN`); the role cannot be passed on yet.
- Afterwards the browser is signed out; the same address can sign up again as a new user.

## Data

- `POST /api/auth/account/deletion` with `{ currentPassword, code? }` → `204` ([API reference](../api.md#deleting-the-account)). Field errors `currentPassword: CURRENT_PASSWORD_INCORRECT` and, once the password is right, `code: MFA_CODE_INVALID`; `429` with the limits of the password change.
- `GET /api/me/mfa` says whether a code is needed, `user.isInstanceAdmin` in `GET /api/auth/me` whether the instance admin rule can apply.

## Implementation status

- API since 2026-12-14. The sheet follows. Notifications, push subscriptions and tax exemption data do not exist yet; what happens to today's tables: [data model](../data-model.md#account-deletion).

## Pane components

Pane 0.2.1: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-text-field`, `button[pnButton]` (`destructive`, `plain`).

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
