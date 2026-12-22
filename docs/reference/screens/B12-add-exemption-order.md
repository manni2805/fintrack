# B12 · Add exemption order

Source: screen catalogue → B12 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

> **E2: approved on 2026-12-18, first version** ([ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md)). The tax exemption belongs to a person or a couple, not to the household ([ADR 0002](../../adr/0002-tax-exemption-per-person.md)).

## Purpose

Create or edit an exemption order for a bank.

## Content

- Text “Exemption 2026 · {holder} · allowance €1,000.00” (the allowance of the holder: single or joint, from `exemption_allowance`)
- Bank (`pn-select`): first the banks of the accounts the user may see in any of their households (only the bank, no account data), then the whole bank catalogue, then “Other bank” with a name field. Banks with an order in this year are disabled; hint “Your banks first, then all others. Banks with an order in {year} can’t be chosen.” Orders belong to a bank, not to an account.
- Order amount (hint “Already distributed to other banks: {0}. Still free: {1}.”)

## Action

Primary action: “Add order” (`filled lg block`).

- In edit mode also “Delete order” (`variant="destructive"`, `lg block`; only without usages).

## Rules

- Sum of all orders of the exemption year ≤ its allowance; a bank only once per exemption year.
- Only the managing user, in the owning private household; never through a household the holder is shared into. The bank picker lists the user’s own banks first ([ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md), point 6).
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- Built in `features/exemption/order-sheet.ts`, opened by `ExemptionActions` from S09. The ids of the order and of a year that does not exist yet are made with the sheet and stay the same for the next try ([ADR 0017](../../adr/0017-api-conventions.md)), so nothing is created twice.
- “Already distributed to other banks” does not count the order that is edited. More than what is free is an error at the amount while typing; less than what is used is one on saving, with the amount.
- If the banks of the user cannot be read, the catalogue is offered in its own order.
- “Delete order” asks with `PnDialog.confirm()`; there is no Undo. With usages it is disabled, with the reason below it.
- A year that was deleted elsewhere is created anew with the next try; an order that was deleted elsewhere closes the sheet with a message.

## Data

- `POST /api/exemption-years/:id/orders`
- `PATCH /api/exemption-orders/:id`
- `DELETE /api/exemption-orders/:id`

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-select`, `pn-text-field`, `button[pnButton] variant="destructive"`.

FinTrack-own: amount field (`pn-text-field` with `inputmode="decimal"` and “€” as `prefix` in English or `suffix` in German, parsed to cents by `parseAmountToCents()`, live hint in `hint`).

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Add order
- Button: Close
- Label: Account
- Field: select:select-one
- Label: Order amount
- Field: input:text “0,00“
- Button: Add order (filled)
