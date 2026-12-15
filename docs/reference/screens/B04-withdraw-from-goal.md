# B04 · Withdraw from goal

Source: screen catalogue → B04 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; a declarative `<pn-sheet>`, because its title follows the type and `PnSheet.open()` cannot change a title). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Deposit or withdraw for a specific goal (from S03).

## Content

- as B03, goal pre-selected

## Action

Primary action: “Save withdrawal” (`filled lg block`).

## Rules

- as B03
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- The sheet of [B03](B03-deposit-choose-goal.md), opened from S03 by “Deposit” or “Withdraw” with that type and the goal of the page. “Pay out now” in [B08](B08-goal-reached.md) opens it with type withdrawal and the whole saved amount.

## Data

- `POST /api/households/:hid/bookings`

## Pane components

as B03.

## Elements in the prototype (English UI)

- Heading: Withdraw
- Button: Close
- Label: Type
- Segmented: + Deposit − Withdrawal
- Label: Amount
- Field: input:text “0,00“
- Label: Date
- Chip: Today
- Chip: Yesterday
- Chip: 2 days ago
- Chip: Other date
- Label: savings goal
- Field: select:select-one
- Label: Note (optional)
- Field: textarea:textarea “e.g. Christmas bonus“
- Button: Save withdrawal (filled)
