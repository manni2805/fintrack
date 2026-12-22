# S10 · Exemption order

Source: screen catalogue → S10 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|            |                                |
| ---------- | ------------------------------ |
| Route      | `/exemption/orders/:id`        |
| Navigation | Sub-page of S09; title = bank. |

> **E2: approved on 2026-12-18, first version** ([ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md)). The tax exemption belongs to a person or a couple, not to the household ([ADR 0002](../../adr/0002-tax-exemption-per-person.md)).

## Purpose

One exemption order with its usages.

## Layout

- Card: large “Used 2026”, “of €500.00 order”, badge “Almost used up” (`pn-badge tone="warning"`), progress bar (with a `label`); tiles Order, Used (%), Free (`pn-stat`).
- Section “Usage” with “Add usage” (`tinted sm`): note, date, amount.
- Row “All usage” (S12 pre-filtered).

## Actions

- … → Edit order (B12), Add usage (B13), All usages (S12)
- Usage → B14

## Rules

- The usages of an order never exceed it: B13 and B14 refuse more (`422 EXEMPTION_ORDER_EXCEEDED`), and B12 refuses an amount below them (`422 EXEMPTION_ORDER_BELOW_USAGE`). There is no overrun to show.
- Header shows the holder (person or couple) of the order’s exemption year.

## Implementation status

- Built in `features/exemption/order-page.ts`, on `HouseholdRecordPage` like [S03](S03-savings-goal-detail.md): an order that the active household does not show makes the household active that does (the notification “Tax exemption 80% used” does so): the private one for the user’s own, otherwise a shared one it is shared into. An order that is shared into the active household stays there, also the user’s own. An order that does not exist, or that none of the user’s households shows, says “Not found” with a way back. Back leads to where the user came from; after a direct visit to S09 with the year and the holder of the order.
- The order and its sums are those of its year in `ExemptionService`, so the page follows every change in a sheet. The usages are `ft-usage-list`, shared with [S12](S12-usage.md).
- The bank is only the title of the page, so there is no logo here; the logo is in the row on S09.
- “Used (%)” is rounded down: 100 % means that the whole order is used. The badges are those of S09 (“Almost used up”, “Used up”).
- “All usages” (row and menu entry) shows once the order has a usage, and “Add usage” once its tax year has started. An order for the next year says from which day on.
- In a shared household read-only as on [S09](S09-tax-exemption.md): the banner, no “…”, no “Add usage”, and usages that open nothing. “All usages” stays.
- After “Delete order” in B12 the page goes back to where it was opened.

## Data

- `GET /api/exemption-orders/:id` (with its used sum), `GET /api/exemption-years/:id/usages?orderId=`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-section-header` (heading level 2–6; “Show all” with `showAll` / `(showAllClick)`, or “Add …” `tinted sm` in the `pnAction` slot), `pn-nav-bar mode="inline"`, `pn-card`, `pn-progress-bar` (with `label`), `pn-stat`, `pn-badge`, `pn-list` / `pn-list-row`, `pn-menu`.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: ING
- Button: Bell (count 3)
- Button: More actions
- Heading: Usage
- Button: Enter usage (tinted)
- Row: Interest Q3 30 September 2026 €211.35
- Row: Interest Q2 30 June 2026 €104.10
- Row: Interest Q1 31 March 2026 €96.40
- Row: All usage With filters by order and month
