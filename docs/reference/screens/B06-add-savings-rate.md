# B06 · Add savings rate

Source: screen catalogue → B06 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Create a savings rate for a goal.

## Content

- Text “For “Car insurance”. Deposits are booked automatically on the due date.”
- Amount per deposit
- Rhythm (like repeat)
- First deposit (date)
- End: Never / When the goal is reached / On a date / After a number of deposits (`pn-radio-group` with a `label`)
- Below the fields a preview (“Adds €45.00 monthly from 28 December until €540.00 is saved.”)

## Action

Primary action: “Add savings rate” (`filled lg block`).

## Rules

- The background job (a timer in the API until pg-boss, [ADR 0025](../../adr/0025-savings-rates-run-in-the-api-process.md)) books due rates on the due date when it is 06:00 in the household ([ADR 0032](../../adr/0032-time-zone-per-household.md)) and catches up on missed dates; unique (`rate_id`, `booking_date`) prevents double bookings.
- Notifications “Savings rate tomorrow” and “Savings rate booked” according to the settings.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- Built in `features/rates/`: `RateSheet` sits in the page of the goal (S03), `RateForm` is the form of B06 and [B07](B07-edit-savings-rate.md). “Add savings rate” is there with `rates.write`, disabled offline. Closing the sheet discards the input, except while a rate is on its way.
- Amount from €0.01 to the largest amount; rhythm as in B01 without “Don’t repeat”, monthly at first; first deposit today at first, then any later day. “Today” is the day in the household, as the API books ([ADR 0032](../../adr/0032-time-zone-per-household.md)), whatever time zone the device is in. When the clock of the device shows another time than the one of the household, a line below the date says which day counts: “The household’s day counts: in Tokyo, today is 15 December.”
- End: only the field of the choice shows – “Last day”, not before the first deposit, or “Number of deposits” from 1 to 999. For a repeating goal “When the goal is reached” says that the rate then ends and does not go on in the next cycle.
- The preview shows once the form is complete and describes the button for screen readers. It says what is booked at once (a first deposit of today), when the next deposit comes, how long the rate runs, and when no more deposits follow or a reached goal ends the rate without one.
- The answer changes progress and list on S03 and S02 at once; with a deposit in it the page reads its last transactions again. A deposit that reaches the goal opens [B08](B08-goal-reached.md) instead of the toast “Savings rate added”. A rate that ended with its first deposit says “Saved. The savings rate has ended.”
- A repeated try sends the same id, so a lost answer never leads to a second rate; what that answer would have said (goal reached) is worked out from the goal before.
- Errors of the API stand at their field; `RATE_LIMIT_REACHED` stands above the button. If the goal is gone, the sheet closes with a toast.

## Data

- `POST /api/goals/:id/rates` → `{ rate, goals, events }`

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-text-field`, `pn-select`, `pn-date-field`, `pn-radio-group`, `pn-field-group`.

FinTrack-own: amount field (`pn-text-field` with `inputmode="decimal"` and “€” as `prefix` in English or `suffix` in German, parsed to cents by `parseAmountToCents()`, live hint in `hint`).

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Add savings rate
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
- Button: Add savings rate (filled)
