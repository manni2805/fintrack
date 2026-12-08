# S12 · Usage

Source: screen catalogue → S12 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------- |
| Route (proposal) | `/exemption/usage?year=…&holder=…` (no collision with year routes)                    |
| Navigation       | Sub-page of S09 or S10; title “Usage”; `pn-icon-group` with bell and “+” (add usage). |

> **E2: UI proposal pending owner approval.** The tax exemption belongs to a person or a couple, not to the household ([ADR 0002](../../adr/0002-tax-exemption-per-person.md)). The data aspects below follow the per-person model; layout and flow are a proposal until the owner approves them.

## Purpose

Filter all recorded usages.

## Layout

- Year (all years always selectable; up to three `pn-segmented`, from four `pn-select`), order and month as `pn-multi-select`; for the holder selected on S09.
- List header with count and sum (“5 usages · €541.80”).
- List: note, date · bank, amount; ten per page (`pn-pagination` from 840 px, “Load more” below).

## Actions

- “+” → B13 (with the order, if exactly one is filtered; otherwise B13 shows an order picker)
- Usage → B14

## Rules

- No export (decision 29 Nov 2026).

## Data

- `GET /api/exemption-years/:id/usages?orderId=&month=&page=`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.2.1: `pn-nav-bar mode="inline"`, `pn-segmented` / `pn-select`, `pn-multi-select`, `pn-list` / `pn-list-row`, `pn-pagination` (desktop), `pn-empty-state`.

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
