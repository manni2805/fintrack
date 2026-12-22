# B32 · Add person

Source: owner decision of 2026-12-18 ([ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md), point 3); not in the prototype.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

> **E2: approved on 2026-12-18, first version** ([ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md)). Persons belong to the managing user’s private household ([ADR 0002](../../adr/0002-tax-exemption-per-person.md)).

## Purpose

Add a person without an account – a child, or a partner – whose tax exemption the managing user keeps. In edit mode: rename or delete such a person.

## Content

- Name (`pn-text-field`, 1–60 characters, trimmed; hint “For a child or someone without an own FinTrack account. Only you see and keep their tax exemption, unless you share it.”)

## Action

Primary action: “Add person” (`filled lg block`); in edit mode “Save changes”.

- In edit mode also “Delete person” (`variant="destructive"`, `lg block`; only for a person without orders – otherwise disabled with the hint “{name} has exemption orders and can’t be deleted.”). Deleting asks with `PnDialog.confirm()`; there is no Undo.

## Rules

- Opened from the last option “Add person …” of the holder picker “For” on S09 and of the partner picker on B15; in edit mode from S09 “…” → “Edit {name}” while the person or their couple is selected.
- After adding, the new person is selected on S09 with an empty year (or, from B15, chosen as the partner).
- Only the managing user, in their private household. The user’s own person (linked to their account) is not edited here; its name is the account name.
- A person created here is never linked to an app user in the first version (decided defaults in the [data model](../data-model.md#decided-defaults-for-e2)).
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- Built in `features/exemption/person-sheet.ts`, opened by `ExemptionActions`. The id of a new person is made with the sheet ([ADR 0017](../../adr/0017-api-conventions.md)).
- “Delete person” is disabled while the person has a year with orders, alone or in a couple; the reason stands below the button. Years without orders are deleted with the person, because the API refuses a person with years (`409 PERSON_HAS_HOLDERS`); the question names the joint ones.
- The hint of the name leaves out “unless you share it” until sharing exists (B33).
- From the partner picker of B15 it opens above that sheet.

## Data

- `POST /api/households/:hid/persons`
- `PATCH /api/persons/:id`
- `DELETE /api/persons/:id`

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-text-field`, `button[pnButton] variant="destructive"`, `PnDialog.confirm()`.

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions`; the disabled primary action points at it with `aria-describedby`.
