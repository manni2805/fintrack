# B07 · Edit savings rate

Source: screen catalogue → B07 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Edit or end a savings rate.

## Content

- as B06, pre-filled; hint “11 deposits booked so far. The start date determines the dates.”

## Action

Primary action: “Save changes” (`filled lg block`).

- Second action “End savings rate” (`variant="destructive"`, `lg block`; Pane has no red button).

## Rules

- “End savings rate” (with `PnDialog.confirm()`) sets status `ended`; booked deposits remain.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Data

- `PATCH /api/rates/:id`
- `POST /api/rates/:id/end`

## Pane components

as B06, plus `button[pnButton] variant="destructive"` and `PnDialog.confirm()`.

## Elements in the prototype (English UI)

- Heading: Edit savings rate
- Button: Close
- Label: Amount per deposit
- Field: input:text “0,00“
- Label: Rhythm
- Field: select:select-one
- Label: First deposit
- Field: input:date
- Label: End
- Label: Never
- Field: input:radio
- Label: When the goal is reached
- Field: input:radio
- Label: On a date
- Field: input:radio
- Label: After a number of deposits
- Field: input:radio
- Button: Save changes (filled)
- Button: End savings rate (destructive)
