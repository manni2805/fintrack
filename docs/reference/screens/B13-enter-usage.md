# B13 · Enter usage

Source: screen catalogue → B13 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

> **E2: approved on 2026-12-18, first version** ([ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md)). The tax exemption belongs to a person or a couple, not to the household ([ADR 0002](../../adr/0002-tax-exemption-per-person.md)).

## Purpose

Record a usage (interest/dividends credited against the order).

## Content

- Order (`pn-select`) when B13 opens without a pre-selected order (from S09 or S12); otherwise the text “ING · €411.85 of €500.00 used so far”
- Amount (“Interest or dividends offset against the order.”)
- Date
- Note (optional, e.g. “Interest Q4”; hint “At most 140 characters.” and `maxlength`)

## Action

Primary action: “Add usage” (`filled lg block`).

## Rules

- From 80 % usage: notification to the managing user (`exemption80`), also for a child’s orders.
- Only the managing user, in the owning private household.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- Built in `features/exemption/usage-sheet.ts`, opened by `ExemptionActions`. The id of the usage is made with the sheet and stays the same for the next try ([ADR 0017](../../adr/0017-api-conventions.md)).
- The hint of the amount says what is still free, and what stays free while typing. More than that is an error at the field with the amount that is free, also when the API refuses it (`EXEMPTION_ORDER_EXCEEDED`), because something was added elsewhere.
- The date lies in the tax year of the order and not after today in Germany. It starts with today, for a past year with 31 December, when banks credit the interest.
- With one order in the year it is chosen already.
- The account of a usage (`accountId`) has no field.

## Data

- `POST /api/exemption-orders/:id/usages`

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-select`, `pn-text-field`, `pn-date-field`.

FinTrack-own: amount field (`pn-text-field` with `inputmode="decimal"` and “€” as `prefix` in English or `suffix` in German, parsed to cents by `parseAmountToCents()`, live hint in `hint`).

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Enter usage
- Button: Close
- Label: Amount
- Field: input:text “0,00“
- Label: Date
- Field: input:date
- Label: Note (optional)
- Field: input:text “e.g. interest Q4“
- Button: Enter usage (filled)
