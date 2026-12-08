# B15 · Assessment

Source: screen catalogue → B15 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

> **E2: UI proposal pending owner approval.** The tax exemption belongs to a person or a couple, not to the household ([ADR 0002](../../adr/0002-tax-exemption-per-person.md)). The data aspects below follow the per-person model; layout and flow are a proposal until the owner approves them. All exemption data of a holder lives in the managing user’s private household; other households see it only through a share, read-only ([ADR 0011](../../adr/0011-household-permissions-and-isolation.md#exception-tax-exemption-shared-into-another-household)).

## Purpose

Set the assessment for a year.

## Content

- Year
- Assessment: Single (€1,000) / Joint (€2,000) (`pn-radio-group` with a `label`; amounts of the year from `exemption_allowance`)
- With “Joint”: the partner (`pn-select` of the persons of the owning private household – a person without an account or a person linked to the partner’s app user – plus “Add person”; proposal)
- When the partner already has a single year of this tax year in the household: warning that both years are merged into one joint year and orders at the same bank are summed (proposal)
- When the joint holder is shared differently than the single one: hint where the year will be visible afterwards (shares belong to the holder; proposal)

## Action

Primary action: “Save” (`filled lg block`), the only button (E6, [ADR 0006](../../adr/0006-assessment-sheet-save-only.md)). The sheet closes by X, swipe or a tap outside.

## Rules

- Switching to single is only possible when the orders fit into the single allowance.
- A person has one exemption year per tax year (checked in the owning household).
- Only the managing user, in the owning private household; not offered in a household the holder is shared into.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Data

- `PATCH /api/exemption-years/:id` (`mode`, `personIds`)
- `GET /api/households/:hid/persons`

## Pane components

Pane 0.2.1: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-radio-group`, `pn-select`, `pn-banner tone="warning"` (merge warning).

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Open points / notes

- Resolved by E6: only “Save”. The prototype’s “Cancel (tinted)” in the capture below is outdated.
- E2: marriage or separation within a year and the merge flow are proposals (see [data model](../data-model.md#proposed-defaults-for-open-e2-questions)).

## Elements in the prototype (English UI)

- Heading: Assessment
- Button: Close
- Label: year
- Field: select:select-one
- Label: Assessment
- Field: select:select-one
- Button: Cancel (tinted)
- Button: Save (filled)
