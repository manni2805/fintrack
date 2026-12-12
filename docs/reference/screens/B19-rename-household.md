# B19 · Rename household

Source: screen catalogue → B19 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Rename a household.

## Content

- Name

## Action

Primary action: “Save name” (`filled lg block`).

## Rules

- Admins only. The private household can be renamed too; until then it shows the translated default name.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status (households slice)

- Built with B18 (`household-name-sheet.ts`), opened from "More actions" on S13 for admins. "Save name" stays disabled until the name changed. A household that is gone (404) closes the sheet with a toast.

## Data

- `PATCH /api/households/:hid`

## Pane components

as B18.

## Elements in the prototype (English UI)

- Heading: Rename household
- Button: Close
- Label: Name
- Field: input:text
- Button: Save name (filled)
