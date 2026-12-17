# B25 · Change password

Source: screen catalogue → B25 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Change password.

## Content

- Current password
- New password with the rules as a list (12 to 128 characters, not a common password; no composition rules)
- Repeat new password
- Show password

## Action

Primary action: “Change password” (`filled lg block`).

## Rules

- Other sessions are signed out; this session gets a new token ([ADR 0012](../../adr/0012-passwords-and-sessions.md)).
- Wrong current password: field error; rate-limited.
- An empty current password is not sent, because the API would count it as a wrong one: “Fill in this field.” at the field, with the focus and announced at every try. Different new passwords are shown at the same time.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Data

- `PUT /api/auth/password`

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-text-field`, `pn-checkbox`.

FinTrack-own: password rules checklist `ft-password-rules`, as on [A02](A02-sign-up.md).

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Implementation status (first slice, auth UI)

- Built in `features/profile/change-password-sheet.ts`, opened with `PnSheet.open()` from S15. The repeated password is compared in the app; current password and rules are checked by the API (field errors). After success the CSRF token is fetched again and a toast confirms; the other sessions have ended.
- Offline the primary action is disabled with the offline line. The sheet closes when the session ends or another user signs in. Deferred: the common-password rule while typing.

## Elements in the prototype (English UI)

- Heading: Change password
- Button: Close
- Label: Current password
- Field: input:password
- Label: New password
- Field: input:password
- Label: Repeat new password
- Field: input:password
- Label: Show password
- Field: input:checkbox
- Button: Change password (filled)
