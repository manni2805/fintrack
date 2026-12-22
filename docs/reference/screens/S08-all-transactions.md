# S08 · All transactions

Source: screen catalogue → S08 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Route (proposal) | `/transactions`                                                                                                                        |
| Navigation       | Sub-page of S06 (also from S01, S07); title “Transactions”; `pn-icon-group` with bell and “Export”. The tab “Accounts” is highlighted. |

## Purpose

Filter and export all bookings of the household.

## Layout

- Filter bar (FinTrack-own layout, `ft-filter-bar`): year (`pn-multi-select`) and a “Filters” button with the number of active filters (“Filters · 2”; screen readers hear “Filters · 2 active”). Below 840 px “Filters” expands month, account, savings goal, savings rate (2 × 2), collapsed at first; from 840 px all five are open (three per row, from 1200 px one row) and the button is not shown. Without a choice every filter shows Pane's “All”, since its label already says what; “All months” would end in “…” at 320 px in German.
- `pn-segmented` All / Paid in / Paid out.
- Row “n transactions”, then the list with goal, date · source, amount.
- Paging: ten entries per page; `pn-pagination` from 840 px, a “Load more” button below (`Pagination.md`: on phones prefer “Load more”).

## Actions

- Export → B11 (takes over years, months, accounts, goals, rates as a filter note)
- Booking → S05

## Rules

- The goal filter depends on the account filter (only goals on the chosen accounts), the rate filter on the goal filter.
- Month is a multi-select; the year select offers the years with bookings (`GET /api/households/:hid/bookings/years`).
- Newest booking date first, then the newest booking; deleted bookings are not listed.
- Export needs a connection: offline the “Export” icon button is disabled with the offline hint ([ADR 0004](../../adr/0004-pdf-export-in-the-backend.md), [ADR 0014](../../adr/0014-offline-read-only.md)).

## Implementation status

- Built in `features/bookings/bookings-page.ts`; the entries are `ft-booking-list` in the same folder, shared with [S04](S04-savings-goal-transactions.md), and the rows `ft-booking-rows`, shared with [S03](S03-savings-goal-detail.md) and [S07](S07-account-detail.md).
- The filters and the page are in the address with the names of the API, only the savings rate as `rate` instead of `rateId` (`/transactions?year=2026&month=12&rate=…&type=out&page=2`): numbers and ids, no names and no amounts. What is not a possible value, not in the household or not visible for the user is left out instead of sent. Changing a filter replaces the entry of the history, so “Back” leaves the page at once; a switch of the household drops the filters.
- An option of the savings rate filter names the goal, the amount and the rhythm (“Car insurance · €45.00 monthly”), ended rates also “Ended”; the active ones come first, each group by when it was made. Rates that would look the same also say when the first deposit is (“from 28 January”). The filter offers the rates of the chosen goals, or of the goals on the chosen accounts; it is disabled while those have none, and left out for a member who cannot see the rates and in a household without rates.
- A goal that is not on one of the chosen accounts is dropped, and so is a savings rate that is not of one of the chosen goals. The account filter is missing for a member who cannot see the accounts ([ADR 0011](../../adr/0011-household-permissions-and-isolation.md)); a member who cannot see the goals finds a page that does not exist.
- While a filter loads, the old entries stay, marked as busy, with a spinner next to the number after one second. An answer for an older filter is ignored. After a change of the filter the number is announced; the focus stays where it is.
- `page` means that page from 840 px, and everything up to it below (at most 1,000 entries at once). After “Load more” the first new entry has the focus. “Back” from [S05](S05-transaction.md) shows as many entries as before, scrolled to the same place, with the focus on the booking that was opened; the list is read again, so an edit, a delete and “Undo” are right.
- Without any transaction the filters are left out.
- The tab is fixed and does not depend on where the page was opened from; a booking opened here has the tab of its savings goal.
- The bell (`ft-notification-bell` in `features/notifications/`) sits in a `pn-icon-group` of the header, `variant="plain"` as Pane’s IconGroup asks, followed by “Export” (`ft-export-button`), which opens [B11](B11-export-transactions.md) with the filters of the page. Its badge is the unread count (“9+” from ten), its name says it (“Notifications, 3 unread”), and it opens [S18](S18-notifications.md), whose Back returns here with the focus on the bell.

## Data

- `GET /api/households/:hid/bookings?year=&month=&accountId=&goalId=&rateId=&type=&page=&pageSize=10`; `GET /api/households/:hid/bookings/years`
- `GET /api/households/:hid/goals`, `GET /api/households/:hid/accounts`, `GET /api/households/:hid/rates` for the filters, each only with the right to see them

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading: skeleton (Z06). Empty: “No transactions yet” (Z12).

## Pane components

Pane 0.3.0: `pn-nav-bar mode="inline"`, `pn-multi-select`, `button[pnButton] variant="tinted"` (“Filters · n”), `pn-segmented`, `pn-list` / `pn-list-row`, `pn-pagination` (desktop), `pn-empty-state`, `pn-skeleton`.

FinTrack-own: collapsible filter bar (layout only).

## Open points / notes

- The collapsible filter bar is FinTrack-own (layout of Pane controls).
- Pane candidate: in `pn-multi-select` an option of three or more lines runs into the next one once the list scrolls, because its rows shrink to the touch size. It shows with long goal names on a phone, in the filters savings goal and savings rate.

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
