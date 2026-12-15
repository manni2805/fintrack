# S09 · Tax exemption

Source: screen catalogue → S09 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                                                                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Route (proposal) | `/exemption?year=2026&holder=<holderId>` (deep links from notifications select year and holder)                                                                                                                                                                                      |
| Navigation       | Tab “Tax exemption”. Large title with the subtitle “Saver’s allowance 2026 · Single assessment · {holder}” or “… · Joint assessment · {holder} & {holder}” (own line below 600 px). Subtitle and household link share the `[pnSubtitle]` slot: subtitle first, household link below. |

> **E2: UI proposal pending owner approval.** The tax exemption belongs to a person or a couple, not to the household ([ADR 0002](../../adr/0002-tax-exemption-per-person.md)). The data aspects below follow the per-person model; layout and flow are a proposal until the owner approves them. All exemption data of a holder lives in the managing user’s private household; other households see it only through a share, read-only ([ADR 0011](../../adr/0011-household-permissions-and-isolation.md#exception-tax-exemption-shared-into-another-household)).

## Purpose

Plan a year’s exemption orders (German _Freistellungsaufträge_) of a person or a couple and track their usage.

## Layout

- Holder picker (proposal): in the private household the user’s own holders; in a shared household the holders members shared into it (only while its exemption switch is on) (`pn-select`; hidden when there is only one), next to the year picker (up to three years `pn-segmented`, from four years `pn-select`, no picker for a single year). Both in a `pn-field-group`.
- “Persons” (proposal, private household only): the managing user adds a person without an account (a child, a partner who does not use the app).
- “Shared with” (proposal, private household only): per holder the shared households it is shared into, with `pn-switch` per household the user is a member of (creates or removes the share).
- From autumn a hint card “Prepare year change 2027” with a button (opens the carry-over sheet, proposed as B31: per order the bank and the amount for the next year, prefilled from the S11 recommendation).
- Section “Distribution”: amount distributed of the holder’s allowance (from `exemption_allowance` of the year: €1,000 single / €2,000 joint from 2023), `pn-share-bar` per bank with a legend, a EUR `format` from `FormatService` and “Still free” as a `muted` part.
- Section “Usage” with “Show all”: used, remaining, share.
- Section “Orders” with “Add order” (`tinted sm`): per bank the logo, used of order, badge “Almost used up” (`pn-badge tone="warning"`) from 80 %.
- Row “Annual review 2026”.

## Actions

- … → Add order (B12), Add usage (B13), Assessment (B15), View (B23), Layout (B24)
- Prepare for the new year → carry-over sheet (B31, proposal)
- Add order → B12
- Order → S10
- Show all → S12
- Annual report → S11

## Rules

- The sum of the orders must not exceed the allowance (field error in B12).
- Notification “Tax exemption 80% used” per order, sent to the users linked to the holders only.
- Assessment “Single” = one person, “Joint” = two persons; the allowance per year comes from `exemption_allowance` (2023 on: €1,000 / €2,000; until 2022: €801 / €1,602).
- Edited only by the managing user in the owning private household. A shared household shows a holder only while the share exists **and** its exemption switch (`share_exemption`) is on; there the page is read-only: no “Add order”, no usage, no assessment, no carry-over ([ADR 0011](../../adr/0011-household-permissions-and-isolation.md#exception-tax-exemption-shared-into-another-household)).
- This feature is specific to German tax law; the English UI keeps the concept and explains it briefly (see `i18n.md` → Terms).

## Data

- `GET /api/households/:hid/exemption-holders`, `GET /api/households/:hid/exemption-years?taxYear=`
- `GET/PUT/DELETE /api/exemption-holders/:id/shares/:hid` (private household only)
- `GET /api/exemption-years/:id`
- `GET /api/households/:hid/persons`
- `POST /api/exemption-years/:id/rollover`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Empty: “No tax exemption orders yet” with an explanation per person and “Add order” (Z11).

## Pane components

Pane 0.3.0: `pn-section-header` (heading level 2–6; “Show all” with `showAll` / `(showAllClick)`, or “Add …” `tinted sm` in the `pnAction` slot), `pn-avatar shape="square"` for the bank logo (own logo or initials; decorative in `[pnIcon]` with `[initials]`, see [foundations](_foundations.md)), `pn-nav-bar mode="large"` (FinTrack switches it to the compact bar on scroll), `pn-segmented` / `pn-select` in `pn-field-group`, `pn-card`, `pn-share-bar` (EUR `format`), `pn-stat`, `pn-list` / `pn-list-row`, `pn-badge`, `pn-menu`.

FinTrack-own: holder picker (proposal).

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Heading: Tax exemption
- Button: Bell (count 3)
- Button: More actions
- Label: year
- Field: select:select-one
- Heading: Prepare year change 2027
- Button: Prepare year change (tinted)
- Heading: Distribution
- Heading: Usage
- Button: Show all (plain)
- Heading: Orders
- Button: Add order (tinted)
- Row: ING ING €411.85 of €500.00 Almost used up
- Row: Trade Republic €129.95 of €400.00
- Row: Sparkasse €0.00 of €100.00
- Row: Annual review 2026
