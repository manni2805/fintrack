# B05 · Edit transaction

Source: screen catalogue → B05 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Edit a booking.

## Content

- as B03, pre-filled
- for a booking from a savings rate: `pn-banner tone="info"` “From savings rate €45.00 monthly – The change applies only to this booking. The savings rate stays unchanged.”

## Action

Primary action: “Save changes” (`filled lg block`).

## Rules

- If the goal changes, the booking moves into the current cycle of the new goal; the rules of B03 hold for both goals (errors of the old goal at the goal field).
- A deposit cannot be lowered below what was withdrawn of it (`amountCents: DEPOSIT_ALREADY_WITHDRAWN` with the amount that has to stay).
- A booking of a completed cycle keeps its goal, type and amount (`409 CYCLE_COMPLETED`); its date and note can change.
- An edit can reach the goal (B08) or complete the cycle like a new booking.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- The form of [B03](B03-deposit-choose-goal.md) and [B04](B04-withdraw-from-goal.md) in `features/bookings/booking-form.ts`, prefilled; opened by `BookingSheet.edit()` on [S05](S05-transaction.md). Only changed values are sent.
- “Save changes” is disabled until something differs, as in the other edit sheets, so nothing is sent without a change.
- The limits and “Balance afterwards” are worked out without the saved booking, also when the goal or the type changes. The API stays the authority; its errors appear at the field they are about, with amounts as money.
- In a completed cycle type, amount and savings goal are a list instead of fields, with the reason below it; date and note can change.
- The banner names the amount and rhythm of the savings rate if S05 knows them, otherwise only “From a savings rate”.
- [B08](B08-goal-reached.md) and “starts again” follow as after a new booking.

## Data

- `PATCH /api/bookings/:id`

## Pane components

as B03, plus `pn-banner tone="info"`.

## Elements in the prototype (English UI)

- Heading: Edit transaction
- Button: Close
- Banner: From savings rate €45.00 monthly The change applies to this booking only. The savings rate stays unchanged.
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
- Button: Save changes (filled)
