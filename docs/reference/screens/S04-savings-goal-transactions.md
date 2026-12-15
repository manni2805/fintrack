# S04 · Savings goal transactions

Source: screen catalogue → S04 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                                |
| ---------------- | ------------------------------------------------------------------------------ |
| Route (proposal) | `/goals/:id/transactions`                                                      |
| Navigation       | Sub-page of S03; title “Transactions”; `pn-icon-group` with bell and “Export”. |

## Purpose

All bookings of one savings goal, with filters.

## Layout

- Like S08, pre-filtered to the goal (“Filters · 1”).
- When repeating, grouped by cycle (“Cycle 2 (current) · 11 transactions”); the counts per cycle come from `GET /api/goals/:id/cycles`.
- “Show all n” at the end of each group.

## Actions

- Export → B11 with the current filter
- Booking → S05

## Rules

- See S08 for filters and paging. `cycleNo` filters only together with exactly one goal.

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
