# S05 · Transaction

Source: screen catalogue → S05 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|            |                                                                           |
| ---------- | ------------------------------------------------------------------------- |
| Route      | `/transactions/:id`                                                       |
| Navigation | Sub-page (from S01, S03, S04, S07, S08); title “Deposit” or “Withdrawal”. |

## Purpose

One booking in detail.

## Layout

- Header: direction icon, large signed amount, type.
- List: savings goal (with cycle), date (weekday), note.
- Section “Details”: source (savings rate with amount/rhythm, or manual), created (when, by whom in shared households; “Deleted user” after an account deletion), “Changed” if applicable.

## Actions

- Savings goal → S03
- … → Edit (B05), Delete (`PnDialog.confirm()`, then `PnToast.show()` with the action “Undo”; the booking is soft-deleted and “Undo” restores it with `POST /api/bookings/:id/restore` within the undo window)

## Rules

- Bookings from a savings rate can be edited; the change applies only to that booking (note in B05).
- Deleting resets “Goal reached” when the balance then falls below the target.
- A deposit that was withdrawn again cannot be deleted (`409 DEPOSIT_ALREADY_WITHDRAWN`), nor a withdrawal without which too much would be saved (`409 SAVED_TOO_HIGH`).
- A booking of a completed cycle cannot be deleted (`409 CYCLE_COMPLETED`), except the payout of the cycle just before the current one while the current one has no bookings: deleting it reopens that cycle (event `cycleReopened`, toast); “Undo” completes it again.
- “Undo” works for 10 minutes after the delete (`409 RESTORE_WINDOW_ENDED`), for everybody who may edit the goals, and only while the booking's cycle is still the current one and the balance allows it (`409 RESTORE_NOT_POSSIBLE`).

## Implementation status

- Built in `features/bookings/booking-page.ts`, on `HouseholdRecordPage` like [S03](S03-savings-goal-detail.md) and [S07](S07-account-detail.md): a booking of another household makes that household active first, switching the household while the page is open leads to [S02](S02-savings-goals.md), and a booking the user cannot see does not exist.
- Opened from the last transactions of S03 and S07 and from the lists of S04 and S08. “Back” leads to the page before; a direct visit goes to the savings goal.
- The cycle stands next to “Savings goal” while the goal repeats, or has had more than one cycle. The note has a section of its own with its line breaks, because Pane cuts the subtitle of a row to two lines; without a note there is none. “Created” names a person only in a shared household.
- The amount and rhythm of a savings rate come from the rates of the goal. Only “Savings rate” shows when the rate is not among them: deleted, not shared with the user, or the booking has moved to another goal.
- “Edit” and “Delete” only with `goals.write`; both are disabled offline, and what is loaded stays readable.
- The question before deleting says what is saved afterwards, and when the goal is then no longer reached or the cycle before goes on. The latter is said exactly when the booking is the payout that completed the cycle before the current one (`payoutBookingId` of `GET /api/goals/:id/cycles`) and the current one has no bookings; when that cannot be read, the question leaves it out, and the toast afterwards says it.
- A refusal is explained in a dialog, because its text is too long for a toast. A delete whose answer got lost and that then finds nothing counts as done.
- After the delete the page before opens again, with the focus on its title. “Undo” is offered for 30 seconds instead of Pane's 8, so that a keyboard or screen reader can reach it; screen readers hear where it is. When the restore was not sent or not answered, “Undo” is offered again; a refusal is said in words. The offer ends with the session and with a switch of the household.
- S02, S03, S04, S07 and S08 follow an edit, a delete and “Undo” without a reload; moving a booking changes both goals.
- The header has the bell first and “More actions” after it; a member who may only view has the bell alone. Back on [S18](S18-notifications.md) leads here again, and from here to the savings goal, as after a direct visit.

## Data

- `GET /api/bookings/:id`, `GET /api/goals/:id`, `GET /api/goals/:id/rates` (only for a booking of a savings rate), `GET /api/goals/:id/cycles` (before deleting a payout of the cycle before)
- `DELETE /api/bookings/:id`, `POST /api/bookings/:id/restore`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-nav-bar mode="inline"`, `pn-amount`, `pn-list` / `pn-list-row`, `pn-card` (note), `pn-menu`, `pn-dialog` (refusal), `PnDialog.confirm()`, `PnToast.show()` with an action.

## Open points / notes

- “Balance afterwards” belongs in an account statement rather than here (feature backlog “account statement”).
- At 320 px a very long name of the person who made the booking can break inside a word, where the browser has no hyphenation for the language.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Deposit
- Button: Bell (count 3)
- Button: More actions
- Row: savings goal Cycle 2 Car insurance
- Row: Date Saturday 28 November 28 November
- Row: Note –
- Row: Source €45.00 monthly Savings rate
