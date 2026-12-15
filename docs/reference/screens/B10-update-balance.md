# B10 · Change balance

Source: screen catalogue → B10 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Enter the balance.

## Content

- Text “Currently €8,450.00 on “Savings account”.”
- New balance (“For an empty account, enter €0.00.”)
- Checkbox “Overdrawn”: makes the amount negative

## Action

Primary action: “Save balance” (`filled lg block`).

## Rules

- Sets `balance_updated_at`, also when the amount is the same, and ends an “Ignore”; the badge “Check balance” disappears.
- Negative amounts are allowed (overdrawn account). “Overdrawn” is ticked at the start when the balance is negative now.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- Built in `features/accounts/balance-sheet.ts`, opened from S07 (button, warning banner, “More actions”). The title is “Change balance”, like the actions that open it.
- The amount field keeps the decimal keypad, which has no minus on iOS; “Overdrawn” (`signed` of `ft-amount-field`) makes the amount negative. A minus that is typed or pasted ticks it.
- After a failed submit the focus goes to the amount field, or back to the button when the error is not about the amount ([error focus](_foundations.md)).

## Data

- `PUT /api/accounts/:id/balance`

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-text-field`.

FinTrack-own: amount field (`pn-text-field` with `inputmode="decimal"` and “€” as `prefix` in English or `suffix` in German, parsed to cents by `parseAmountToCents()`, live hint in `hint`, `pn-checkbox` “Overdrawn”).

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Update balance
- Button: Close
- Label: New balance
- Field: input:text “0,00“
- Button: Save balance (filled)
