# S08 · All transactions

Source: screen catalogue → S08 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| Route (proposal) | `/transactions`                                                                                     |
| Navigation       | Sub-page of S06 (also from S01, S07); title “Transactions”; `pn-icon-group` with bell and “Export”. |

## Purpose

Filter and export all bookings of the household.

## Layout

- Filter bar (FinTrack-own layout, `ft-filter-bar`): year (`pn-multi-select`, “All years”) and a “Filters” button with the number of active filters (“Filters · 2”; screen readers hear “Filters · 2 active”). Below 840 px “Filters” expands month, account, savings goal, savings rate (2 × 2), collapsed at first; from 840 px all five are open (three per row, from 1200 px one row) and the button is not shown. At 320 px in German the placeholders of the 2 × 2 grid end in “…” (“Alle Mon…”); short placeholders or none are the page's choice.
- `pn-segmented` All / Paid in / Paid out.
- Row “n transactions”, then the list with goal, date · source, amount.
- Paging: ten entries per page; `pn-pagination` from 840 px, a “Load more” button below (`Pagination.md`: on phones prefer “Load more”).

## Actions

- Export → B11 (takes over years, months, accounts, goals, rates as a filter note)
- Booking → S05

## Rules

- The goal filter depends on the account filter (only goals on the chosen accounts), the rate filter on the goal filter.
- Month is a multi-select (“All months”); the year select offers the years with bookings (`GET /api/households/:hid/bookings/years`).
- Newest booking date first, then the newest booking; deleted bookings are not listed.
- Export needs a connection: offline the “Export” icon button is disabled with the offline hint ([ADR 0004](../../adr/0004-pdf-export-in-the-backend.md), [ADR 0014](../../adr/0014-offline-read-only.md)).

## Data

- `GET /api/households/:hid/bookings?year=&month=&accountId=&goalId=&type=&page=&pageSize=10` (`rateId` with the savings rates); `GET /api/households/:hid/bookings/years`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading: skeleton (Z06). Empty: “No transactions yet” (Z12).

## Pane components

Pane 0.3.0: `pn-nav-bar mode="inline"`, `pn-multi-select`, `button[pnButton] variant="tinted"` (“Filters · n”), `pn-segmented`, `pn-list` / `pn-list-row`, `pn-pagination` (desktop), `pn-empty-state`, `pn-skeleton`.

FinTrack-own: collapsible filter bar (layout only).

## Open points / notes

- The collapsible filter bar is FinTrack-own (layout of Pane controls).

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Transactions
- Button: Bell (count 3)
- Button: Export
- Label: year
- Button: Filters (tinted)
- Segmented: All Paid in Paid out
- Row: Car insurance 2 days ago · Savings rate Deposit + €45.00
- Row: Emergency fund 26 November · Savings rate Deposit + €10.00
- Row: New bike 21 November Deposit + €180.00
- Row: Christmas presents 18 November · Christmas bonus (share) Deposit + €150.00
