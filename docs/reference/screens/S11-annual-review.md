# S11 · Annual review

Source: screen catalogue → S11 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------ |
| Route (proposal) | `/exemption/years/:id/review`                                                        |
| Navigation       | Sub-page of S09; title “Annual review 2026”; `pn-icon-group` with bell and “Export”. |

> **E2: UI proposal pending owner approval.** The tax exemption belongs to a person or a couple, not to the household ([ADR 0002](../../adr/0002-tax-exemption-per-person.md)). The data aspects below follow the per-person model; layout and flow are a proposal until the owner approves them.

## Purpose

Report on an exemption year with a recommendation for the next one.

## Layout

- Header card “Allowance report”: holder (person or couple, not the household), assessment, as of.
- 1. Summary (used, allowance, granted, unused).
- 2. Usage per bank (columns used/unused).
- 3. Course of the year (line).
- 4. Findings (sentences, e.g. “€458.20 remained unused …”).
- 5. Recommendation for the following year per bank with amount and change.
- Appendix: usages of the year.

## Actions

- Export → B16

## Rules

- Recommendation: the year’s usage plus a buffer, rounded; sum ≤ the allowance of the next year (`exemption_allowance`).
- Findings come from the API as codes plus parameters and are translated by the client.

## Data

- `GET /api/exemption-years/:id/report`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.1.0: `pn-nav-bar mode="inline"`, `pn-card`, `pn-bar-chart`, `pn-line-chart` (both with `label` and a EUR `format` from `FormatService`), `pn-list` / `pn-list-row`.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Annual review 2026
- Button: Bell (count 3)
- Button: Export
- Heading: Tax exemption 2026
- Heading: 1. Summary
- Heading: 2. Usage per bank
- Heading: 3. Over the year
- Heading: 4. Findings
- Row: You used 54% of your allowance. €458.20 remained unused and expired at year end.
- Row: With Trade Republic, €270.05 of the order remained unused (only 32% used).
- Row: With Sparkasse, €100.00 of the order remained unused (only 0% used).
- Heading: 5. Recommendation for 2027
- Row: ING Well used (82%) – plan a little more €710.00 + €210.00
- Row: Trade Republic 32% used – a little less is enough €220.00 − €180.00
- Row: Sparkasse Hardly used (0%) – less is enough €70.00 − €30.00
- Heading: Appendix: usage 2026
