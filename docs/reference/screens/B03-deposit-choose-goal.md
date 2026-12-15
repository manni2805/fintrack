# B03 · Deposit (choose goal)

Source: screen catalogue → B03 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Deposit or withdraw from the overview; the goal is chosen in the sheet.

## Content

- Type: `pn-segmented` + Deposit / − Withdrawal in a `pn-field-group`
- Amount (FinTrack-own amount field without icon; “€” as the field's `prefix` in English, `suffix` in German; live hint “+€0.00 · Balance afterwards …” in the `hint`)
- Date: chips Today / Yesterday / 2 days ago / Other date in a `pn-field-group` (single choice kept by FinTrack); the `pn-date-field` appears only with “Other date” (it follows the device language)
- Savings goal (required, `pn-select`)
- Note (optional; hint “At most 140 characters.” and `maxlength` – Pane has no counter)

## Action

Primary action: “Save deposit / Save withdrawal” (`filled lg block`).

## Rules

- A withdrawal can be at most the saved amount (`amountCents: WITHDRAWAL_EXCEEDS_SAVED` with the amount); the saved amount can be at most €999,999,999.99 (`SAVED_TOO_HIGH`).
- The date can be at most tomorrow in UTC, which is today somewhere (`bookingDate: DATE_IN_FUTURE`).
- The note may have several lines.
- Amount > 0, two decimals; stored internally as whole cents.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Data

- `POST /api/households/:hid/bookings`

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-segmented`, `pn-chip`, `pn-field-group`, `pn-date-field`, `pn-select`, `pn-text-field`, `pn-banner`.

FinTrack-own: amount field `ft-amount-field` (a form control around `pn-text-field` with `inputmode="decimal"` and “€” as `prefix` in English or `suffix` in German; the value is whole cents parsed by `parseAmountToCents()`; required, minimum and maximum are Angular validators in cents on the control, and the field shows their messages once touched; live hint in `hint`).

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Deposit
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
- Button: Save deposit (filled)
