# S09 · Tax exemption

Source: screen catalogue → S09 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                                                                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Route (proposal) | `/exemption?year=2026&holder=<holderId>` (deep links from notifications select year and holder)                                                                                                                                                                                      |
| Navigation       | Tab “Tax exemption”. Large title with the subtitle “Saver’s allowance 2026 · Single assessment · {holder}” or “… · Joint assessment · {holder} & {holder}” (own line below 600 px). Subtitle and household link share the `[pnSubtitle]` slot: subtitle first, household link below. |

> **E2: approved on 2026-12-18, first version** ([ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md)). The tax exemption belongs to a person or a couple, not to the household ([ADR 0002](../../adr/0002-tax-exemption-per-person.md)). All exemption data of a holder lives in the managing user’s private household; other households see it only through a share, read-only ([ADR 0011](../../adr/0011-household-permissions-and-isolation.md#exception-tax-exemption-shared-into-another-household)).

## Purpose

Plan a year’s exemption orders (German _Freistellungsaufträge_) of a person or a couple and track their usage.

## Layout

- Holder picker “For” (`pn-select`): in the private household the user’s own holders (single “Alex · single”, couple “Alex & Sam · joint”) and persons without a year yet; its last option “Add person …” opens [B32](B32-add-person.md) (private household only). In a shared household the holders shared into it. Hidden when there is only one option and nothing can be added. Next to it the year picker (up to three years `pn-segmented`, from four years `pn-select`, no picker for a single year): the years with data, the current year and, from 1 October (Europe/Berlin), the next year. Both in a `pn-field-group`.
- No section for persons or shares: persons are added from “For” (B32), renamed or deleted through “…” → “Edit {name}”; shares through “…” → “Show in households” ([B33](B33-show-in-households.md)).
- Later ([ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md)): from autumn a hint card “Prepare year change 2027” with the carry-over sheet B31 (per order the bank and the amount for the next year, prefilled from the S11 recommendation).
- Section “Distribution”: amount distributed of the holder’s allowance (from `exemption_allowance` of the year: €1,000 single / €2,000 joint from 2023), `pn-share-bar` per bank with a legend, a EUR `format` from `FormatService` and “Still free” as a `muted` part.
- Section “Usage” with “Show all”: used, remaining, share.
- Section “Orders” with “Add order” (`tinted sm`): per bank the logo, the name, which wraps, used of order, badge “Almost used up” (`pn-badge tone="warning"`) from 80 %, “Used up” at 100 %.
- Row “Annual review 2026” (later, with S11).
- Which of the three sections are there is chosen under “View” (B23), all by default. The pickers, the banners and the empty states are no sections and always there. With every section switched off: “Nothing selected” with “View” in their place.

## Actions

- … → Add order (B12), Add usage (B13), Assessment (B15), Show in households (B33), Edit {name} (B32, one entry per person without an account), all of them in the private household only; View (B23) in every household
- For → Add person … → B32
- Take over orders from {year} → `rollover` of the previous year, then the filled year
- Add order, in the section “Orders”, on an empty year and in “…” → B12
- Order → S10
- Show all → S12
- Annual report → S11

## Rules

- The sum of the orders must not exceed the allowance (field error in B12).
- Notification “Tax exemption 80% used” per order, sent to the managing user (also for a child’s orders).
- Assessment “Single” = one person, “Joint” = two persons; the allowance per year comes from `exemption_allowance` (2023 on: €1,000 / €2,000; until 2022: €801 / €1,602).
- Edited only by the managing user in the owning private household. A shared household shows a holder only while the share exists **and** its exemption switch (`share_exemption`) is on; there the page is read-only: no “Add order”, no usage, no assessment, no carry-over ([ADR 0011](../../adr/0011-household-permissions-and-isolation.md#exception-tax-exemption-shared-into-another-household)).
- This feature is specific to German tax law; the English UI keeps the concept and explains it briefly (see `i18n.md` → Terms).

## Implementation status

- Built in `features/exemption/exemption-page.ts`; `ExemptionService` (`core/exemption/`) holds the persons, the exemption years and the years that were opened with their orders. The tab and the page exist in the private household and in every shared one whose exemption switch is on; elsewhere the page shows “Not found” with a way back, like the other areas a member cannot see.
- Looking creates nothing. “For” is worked out from the persons and the years (`exemption-choice.ts`): the holders with years, then the persons who are in none; `holder` in the address is the id of the holder, or of a person without one. What the address asks for and does not exist falls back to the user's own holder and the current tax year in Berlin. A choice replaces the entry in the history, so Back leaves the page.
- The year picker leaves out a year that a person has with another holder: a person has one exemption year per tax year, so “Alex · single” would show an empty 2026 although Alex and Sam have joint orders in it.
- The logos of the orders, also in the orders of the year before, come from `BanksService` as on [S06](S06-accounts.md). In a shared household they are the logos of that household.
- Only the segmented year stands in a `pn-field-group`. A `pn-select` has its own label, and Pane has no group for a single field with a label.
- “Remaining” and “Share” are of the allowance, not of the distributed amount; the share is rounded down. The badges compare cents: “Almost used up” from 80 %, “Used up” at 100 %.
- “…” has “Assessment” and an entry “Edit {name}” for every person of the holder without an account, so a partner who exists only in a couple can be renamed too.
- An order opens [S10](S10-exemption-order.md); it is changed from there. “Show all” leads to [S12](S12-usage.md) for the year and the holder shown, once anything is used. “…” has “Add usage” ([B13](B13-enter-usage.md)) for a year that has orders and has started.
- The exemption year is created with the first thing the user saves: an order (B12), the take-over or the assessment (B15). After B15 the page and its address show the holder the year has moved to.
- “Take over orders from {year}” is sent once for a double tap. After a lost answer the years are read again and tell whether it was done. If the year got orders elsewhere, the page shows them and says so; if the orders do not fit into the allowance of the new year, a message above the buttons says to add them one by one with lower amounts.
- “No tax exemption orders yet” is for a holder without orders in any year; otherwise the title names the year.
- “…” has “Show in households” ([B33](B33-show-in-households.md)) for a holder with a year. A person without one is no holder yet and has nothing to show.
- In a shared household `ExemptionService.canChange` is off, and nothing on S09, S10 and S12 leads to a change. “For” and the years come from the holders shared there only. A year of a person with a holder who is not shared does not show, and the page does not hint at it. When two options of “For” read the same, they add who shares them (“Alex · single · from Kim”).
- The user’s own tax exemption is read-only in a shared household too: “View only. Shared by you. You can change it in your private household.” The API leaves out `sharedByName` for them.
- “View” opens [B23](B23-view-overview.md) with “Distribution”, “Usage” and “Orders”. It is in “…” in a shared household too, where it is the only entry, as it changes only what the user sees; there it is chosen apart from the private household. The choice applies to every year and holder. Until it is known (`PageViewsService`) the page shows only its loading state; if it cannot be read, all sections. Without “Orders” the page has no “Add order” for a year with orders, so “…” offers it too, always and as its first entry; without “Usage” there is no “Show all”.
- Not built yet: the row “Annual review”, “Hide previous years” and “Layout” (B24).
- When the household switches the area off while one of the three pages is open, the page is left for the start page with “The tax exemption is no longer shown in this household.”

## Data

- `GET /api/households/:hid/exemption-holders`, `GET /api/households/:hid/exemption-years?taxYear=`
- `GET/PUT/DELETE /api/exemption-holders/:id/shares/:hid` (private household only)
- `GET /api/exemption-years/:id`
- `GET /api/households/:hid/persons`
- `POST /api/exemption-years/:id/rollover`
- `GET /api/me/preferences` → `pageViews[householdId].exemption`, the sections that are switched on

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

- Empty: “No tax exemption orders yet” with one sentence on what an exemption order is and “Add order” (Z11).
- Empty year whose previous year has orders: “No orders for 2027 yet”, “Your orders stay valid at the banks until you change them.”, the primary button “Take over orders from 2026” (`filled lg block`), “Add order” (`tinted lg block`) and the banks and amounts that would be taken over.
- Shared household with nothing shared into it: “No tax exemption is shared here. You can share yours from your private household.” The tab is hidden while the household’s `share_exemption` is off.
- Shared household: read-only, `pn-banner` (info) “View only. Shared by {name}.” (`sharedByName` of the holder) above the sections; “…” with “View” alone, no “Add order”.

## Pane components

Pane 0.3.0: `pn-section-header` (heading level 2–6; “Show all” with `showAll` / `(showAllClick)`, or “Add …” `tinted sm` in the `pnAction` slot), `pn-avatar shape="square"` for the bank logo (own logo or initials; decorative in `[pnIcon]` with `[initials]`, see [foundations](_foundations.md)), `pn-nav-bar mode="large"` (FinTrack switches it to the compact bar on scroll), `pn-segmented` / `pn-select` in `pn-field-group`, `pn-card`, `pn-share-bar` (EUR `format`), `pn-stat`, `pn-list` / `pn-list-row`, `pn-badge`, `pn-menu`.

FinTrack-own: none – the holder picker is a `pn-select` whose last option opens B32.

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
