# B14 · Edit usage

Source: screen catalogue → B14 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

> **E2: approved on 2026-12-18, first version** ([ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md)). The tax exemption belongs to a person or a couple, not to the household ([ADR 0002](../../adr/0002-tax-exemption-per-person.md)).

## Purpose

Edit or delete a usage.

## Content

- as B13, pre-filled

## Action

Primary action: “Save changes” (`filled lg block`).

- Second action “Delete usage” (`variant="destructive"`, `lg block`).

## Rules

- “Delete usage” with `PnDialog.confirm()`; afterwards `PnToast.show()` with “Undo” (soft delete; “Undo” calls `POST /api/exemption-usages/:id/restore` within the undo window).
- Only the managing user, in the owning private household.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- Built in `features/exemption/usage-sheet.ts`, shared with [B13](B13-enter-usage.md). It sends only what has changed. The order of a usage cannot be changed; its account stays as the API sent it.
- “Undo” is the one of the transactions (`UndoToast`). If it is no longer possible, a toast says why: the time is over, the order has no room left, or the usage is gone.

## Data

- `PATCH /api/exemption-usages/:id`
- `DELETE /api/exemption-usages/:id`, `POST /api/exemption-usages/:id/restore`

## Pane components

as B13, plus `button[pnButton] variant="destructive"`, `PnDialog.confirm()` and `PnToast.show()`.

## Elements in the prototype (English UI)

- Heading: Edit usage
- Button: Close
- Label: Amount
- Field: input:text “0,00“
- Label: Date
- Field: input:date
- Label: Note (optional)
- Field: input:text “e.g. interest Q4“
- Button: Save changes (filled)
- Button: Delete usage (destructive)
