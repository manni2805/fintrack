# S12 · Usage

Source: screen catalogue → S12 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|            |                                                                                       |
| ---------- | ------------------------------------------------------------------------------------- |
| Route      | `/exemption/usage?year=…&holder=…&order=…&month=…` (no collision with year routes)    |
| Navigation | Sub-page of S09 or S10; title “Usage”; `pn-icon-group` with bell and “+” (add usage). |

> **E2: approved on 2026-12-18, first version** ([ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md)). The tax exemption belongs to a person or a couple, not to the household ([ADR 0002](../../adr/0002-tax-exemption-per-person.md)).

## Purpose

Filter all recorded usages.

## Layout

- Year (every year of the holder that has orders; up to three `pn-segmented`, from four `pn-select`), order and month as `pn-multi-select`; for the holder selected on S09.
- List header with count and sum (“5 usages · €541.80”).
- List: note, date · bank (wraps), amount; ten per page (`pn-pagination` from 840 px, “Load more” below).

## Actions

- “+” → B13 (with the order, if exactly one is filtered; otherwise B13 shows an order picker)
- Usage → B14

## Rules

- No export (decision 29 Nov 2026).

## Implementation status

- Built in `features/exemption/usage-page.ts`; the list `ft-usage-list` reads its pages with `PagedListReader`, like [S04](S04-savings-goal-transactions.md) and [S08](S08-all-transactions.md).
- The line below the title names the tax year and the holder, as on S10: with one year there is no choice that would show it.
- Year, holder, orders and months live in the address; a change of a filter is no step of the history. The filters always show: there are at most three. The order filter shows from two orders on.
- What the address asks for and does not exist is left out before the list is read: the API answers `404` to an order the year does not have. If an order was deleted meanwhile, the year is read again and the filter goes.
- Another year keeps the months and drops the orders, which belong to a year.
- Count and sum come from the API and are those of the filter.
- “+” is there for a year that has started. A holder without orders sees “No tax exemption orders yet”.
- In a shared household read-only as on [S09](S09-tax-exemption.md): the banner, no “+”, and usages that open nothing; the filters work as usual. With nothing shared there the page says so like S09.

## Data

- `GET /api/exemption-years/:id/usages?orderId=&month=&page=`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-nav-bar mode="inline"`, `pn-segmented` / `pn-select`, `pn-multi-select`, `pn-list` / `pn-list-row`, `pn-pagination` (desktop), `pn-empty-state`.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Usage
- Button: Bell (count 3)
- Button: Enter usage
- Label: year
- Field: select:select-one
- Label: Order
- Label: month
- Row: Interest Q3 30 September 2026 · ING €211.35
- Row: Dividend 15 September 2026 · Trade Republic €41.75
- Row: Interest June 1 July 2026 · Trade Republic €88.20
- Row: Interest Q2 30 June 2026 · ING €104.10
