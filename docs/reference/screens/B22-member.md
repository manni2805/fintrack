# B22 · Member

Source: screen catalogue → B22 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Manage a member (admins only).

## Content

- Avatar, name, e-mail, member since …
- `pn-switch` “Can edit”

## Action

No primary action.

- “Make manager” (`tinted`, `lg block`), “Remove member” (`variant="destructive"`, `lg block`). For another manager: “Make member” instead of “Make manager”.

## Rules

- “Make manager” adds an admin, it does not hand over; “Remove member” with `PnDialog.confirm()`, which also says that a tax exemption they share here is no longer shown.
- The last admin cannot be demoted or removed.
- Accounts of a removed member stay in the household without an owner; admins look after them.
- Open invitations of a manager who is removed or becomes a member end at once.
- Offline: “Make manager” / “Make member” and “Remove member” are disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status (households slice)

- Built in `features/household/member-sheet.ts`, opened from a member row on S13 by admins.
- "Can edit" exists only for members: managers may edit everything anyway. It applies at once and moves back if the change fails.
- The user's own row offers "Make member" (step down, confirmed with `PnDialog.confirm()`) and no "Remove member" – leaving is on S13. `409 LAST_ADMIN` shows "Make someone else a manager first." above the buttons.
- The question before “Remove member” says that the accounts of the person stay in the household without an owner.
- A member who is gone (404) closes the sheet with a toast; S13 reads the household again whenever the sheet closes.

## Data

- `PATCH /api/households/:hid/members/:userId` (`role`, `canEdit`)
- `DELETE /api/households/:hid/members/:userId`

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-avatar`, `pn-list-row` with `pn-switch`, `button[pnButton]` (`tinted`, `destructive`), `PnDialog.confirm()`.

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled “Make manager” / “Make member” and “Remove member” point at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Member
- Button: Close
- Row: Can edit savings goals
- Button: Make manager (tinted)
- Button: Remove member (destructive)
