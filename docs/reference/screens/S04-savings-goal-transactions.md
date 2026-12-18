# S04 · Savings goal transactions

Source: screen catalogue → S04 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                                |
| ---------------- | ------------------------------------------------------------------------------ |
| Route (proposal) | `/goals/:id/transactions`                                                      |
| Navigation       | Sub-page of S03; title “Transactions”; `pn-icon-group` with bell and “Export”. |

## Purpose

All bookings of one savings goal, with filters.

## Layout

- The name of the goal, `pn-segmented` All / Paid in / Paid out as in S08. Without the filter bar: year, month and goal are filters of S08.
- When the goal repeats or has had several cycles: first the section “Cycle 2 (current)” with its number of transactions, its first ten and “Show all n”; below it “Previous cycles”, a list with one row per cycle (payout date, number of transactions, amount paid out). A row opens the cycle.
- Otherwise one list with the paging of S08.

## Actions

- Export → B11 with the current filter
- Booking → S05

## Rules

- See S08 for filters and paging. `cycleNo` filters only together with exactly one goal.

## Implementation status

- Built in `features/bookings/goal-bookings-page.ts` with `ft-booking-list`, which also does the paging, the announcements and the way back from S05 as described in [S08](S08-all-transactions.md).
- One cycle is the same page with `?cycle=2` in the address and “Cycle 2” as its title. The entries of an earlier cycle are read only then, so a goal with fifty cycles is as fast as one with two. “Back” leads to the cycles again, with the focus on the one that was open.
- `GET /api/goals/:id/cycles` counts deposits and withdrawals together. While “Paid in” or “Paid out” is chosen, the rows of the previous cycles therefore leave the number out.
- A goal the user cannot see does not exist. Switching the household leads to [S02](S02-savings-goals.md).
- The header has the bell and “Export” as on S08. [B11](B11-export-transactions.md) exports the cycle that is open, else every booking of the goal with all its cycles, with the type of the page; the icon is left out for a goal without bookings.

## Data

- `GET /api/households/:hid/bookings?goalId=…&cycleNo=…`
- `GET /api/goals/:id/cycles`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

as S08.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Transactions
- Button: Bell (count 3)
- Button: Export
- Label: year
- Button: Filters · 1 (tinted)
- Segmented: All Paid in Paid out
- Row: Savings rate 2 days ago · monthly Deposit + €45.00
- Row: Savings rate 28 October · monthly Deposit + €45.00
- Row: Savings rate 28 September · monthly Deposit + €45.00
- Row: Savings rate 28 August · monthly Deposit + €45.00
- Button: Show all 11 (plain)
