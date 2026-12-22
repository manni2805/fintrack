# B15 · Assessment

Source: screen catalogue → B15 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

> **E2: approved on 2026-12-18, first version** ([ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md)). The tax exemption belongs to a person or a couple, not to the household ([ADR 0002](../../adr/0002-tax-exemption-per-person.md)). All exemption data of a holder lives in the managing user’s private household; other households see it only through a share, read-only ([ADR 0011](../../adr/0011-household-permissions-and-isolation.md#exception-tax-exemption-shared-into-another-household)).

## Purpose

Set the assessment for a year.

## Content

- Year
- Assessment: Single (€1,000) / Joint (€2,000) (`pn-radio-group` with a `label`; amounts of the year from `exemption_allowance`)
- With “Joint”: the partner (`pn-select` of the persons of the owning private household – a person without an account or a person linked to the partner’s app user – plus “Add person …”, which opens [B32](B32-add-person.md))
- When the partner already has a year of this tax year in the household: `pn-banner tone="warning"` “{partner} already has own orders for {year}. Delete them first, or choose joint assessment from {year + 1}.” and “Save” is disabled (no merge, [ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md))
- When the joint holder is shared differently than the single one: `pn-banner` (info) where the year will be visible afterwards, e.g. “The joint tax exemption is not shared in any household yet. You can change that with … → Show in households.” (shares belong to the holder)

## Action

Primary action: “Save” (`filled lg block`), the only button (E6, [ADR 0006](../../adr/0006-assessment-sheet-save-only.md)). The sheet closes by X, swipe or a tap outside.

## Rules

- Switching to single is only possible when the orders fit into the single allowance.
- A person has one exemption year per tax year (checked in the owning household).
- Only the managing user, in the owning private household; not offered in a household the holder is shared into.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- Built in `features/exemption/assessment-sheet.ts`, opened by `ExemptionActions` from S09 → “…” → “Assessment”. The partner picker offers everybody but the first person of the holder, who stays in the year.
- Without an exemption year, saving creates one with the chosen assessment.
- A year of the partner **without orders** is no obstacle: saving deletes it first, as the app has no other way to do so. If it is a joint one with somebody else, an info banner says so before.
- Going back to single is refused with the sum of the orders and the amount that has to go first. Otherwise a line says with whom the orders stay.
- Where the year will be visible (`ft-shared-where`) shows when that differs from today, in both directions and also on the way back to single: “… is not shared in any household yet. You can change that with … → Show in households.” or “… is shared in: Wir zwei.” Persons who are no holder yet are shared nowhere. A user without a shared household is not asked for it, and when it cannot be read, the note is missing; saving does not wait for it.

## Data

- `PATCH /api/exemption-years/:id` (`mode`, `personIds`)
- `GET /api/households/:hid/persons`
- `GET /api/households/:hid/exemption-holders`, `GET /api/exemption-holders/:id/shares` (the note)

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-radio-group`, `pn-select`, `pn-banner tone="warning"` (partner has a year) and the info `pn-banner` (shares).

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Open points / notes

- Resolved by E6: only “Save”. The prototype’s “Cancel (tinted)” in the capture below is outdated.
- E2: merging two years on a switch to joint assessment comes later; separation is handled in the next year (see [data model](../data-model.md#decided-defaults-for-e2)).

## Elements in the prototype (English UI)

- Heading: Assessment
- Button: Close
- Label: year
- Field: select:select-one
- Label: Assessment
- Field: select:select-one
- Button: Cancel (tinted)
- Button: Save (filled)
