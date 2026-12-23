# B03 · Deposit (choose goal)

Source: screen catalogue → B03 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; a declarative `<pn-sheet>`, because its title follows the type and `PnSheet.open()` cannot change a title). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Deposit or withdraw from the overview; the goal is chosen in the sheet.

## Content

- Type: `pn-segmented` + Deposit / − Withdrawal in a `pn-field-group`
- Amount (FinTrack-own amount field without icon; “€” as the field's `prefix` in English, `suffix` in German; live hint “+€0.00 · Balance afterwards …” in the `hint`)
- Date: chips Today / Yesterday / 2 days ago / Other date in a `pn-field-group` (single choice: `ft-choice-chips`); the `pn-date-field` appears only with “Other date” (it follows the device language)
- Savings goal (required, `pn-select`)
- Note (optional, `pn-text-area`; hint “At most 140 characters.” and `maxlength` – Pane has no counter)

## Action

Primary action: “Save deposit / Save withdrawal” (`filled lg block`).

## Rules

- A withdrawal can be at most the saved amount (`amountCents: WITHDRAWAL_EXCEEDS_SAVED` with the amount); the saved amount can be at most €999,999,999.99 (`SAVED_TOO_HIGH`).
- The date can be at most tomorrow in UTC, which is today somewhere (`bookingDate: DATE_IN_FUTURE`).
- The note may have several lines.
- Amount > 0, two decimals; stored internally as whole cents.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- Built in `features/bookings/`: `booking-sheet.ts` (the sheet, the toasts and B08), `booking-form.ts` and `booking-date-field.ts`, the same for B03 and [B04](B04-withdraw-from-goal.md). The overview [S01](S01-overview.md) opens B03 and B04 without a goal; the goal select then starts empty and is required.
- The title and the primary button follow the type.
- The hint always shows, with €0.00 before an amount is entered: “+ €25.00 · Balance afterwards €105.00”. Without a goal only the amount. For a withdrawal of the last cent of a repeating goal it adds “The goal then starts again.”
- Too high a withdrawal shows its message while typing (“At most €80.00 – that’s how much is saved.”) and is not sent; the API's refusal shows the same text. So does a deposit the goal cannot hold. The goals are read when the form opens and after such a refusal.
- “Today” is the day in the household ([ADR 0032](../../adr/0032-time-zone-per-household.md)); the line of [B06](B06-add-savings-rate.md) says so when the device is in another time zone. Another date is accepted from 2000 up to today.
- An error of the API disappears once a value it is about changes; for the amount that is also the type and the goal.
- The device creates the id when the form opens ([ADR 0017](../../adr/0017-api-conventions.md)); the same body goes out again after a lost answer, so nothing is booked twice. `CLIENT_ID_OUT_OF_WINDOW` and `ID_CONFLICT` as in [B09](B09-add-account.md).
- A repeated request answers without events. “Goal reached” and “starts again” are then worked out, but only if this booking alone explains the difference between the goal before and now; otherwise there is a plain success toast.
- Success is a toast: “Deposit saved”, “Withdrawal saved”, with the name of the goal when it is not the one of the page, or “Paid out – “…” starts again at €0.00”. If the goal was reached, [B08](B08-goal-reached.md) follows instead.
- Closed while a booking is on its way: the toast still says how it ended, and opening the sheet before that shows the same form.

## Data

- `POST /api/households/:hid/bookings`

## Pane components

Pane 0.3.0: a declarative `pn-sheet` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-segmented`, `pn-chip`, `pn-field-group`, `pn-date-field`, `pn-select`, `pn-text-area`, `pn-banner`.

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
