# S05 · Transaction

Source: screen catalogue → S05 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                           |
| ---------------- | ------------------------------------------------------------------------- |
| Route (proposal) | `/transactions/:id`                                                       |
| Navigation       | Sub-page (from S01, S03, S04, S07, S08); title “Deposit” or “Withdrawal”. |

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

## Data

- `GET /api/bookings/:id`
- `DELETE /api/bookings/:id`, `POST /api/bookings/:id/restore`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.2.1: `pn-nav-bar mode="inline"`, `pn-amount`, `pn-list` / `pn-list-row`, `pn-menu`, `PnDialog.confirm()`, `PnToast.show()` with an action.

## Open points / notes

- “Balance afterwards” belongs in an account statement rather than here (feature backlog “account statement”).
- Known in German at 320 px: the subtitle can wrap inside the word “Durchlauf”; check line breaking when building.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Deposit
- Button: Bell (count 3)
- Button: More actions
- Row: savings goal Cycle 2 Car insurance
- Row: Date Saturday 28 November 28 November
- Row: Note –
- Row: Source €45.00 monthly Savings rate
