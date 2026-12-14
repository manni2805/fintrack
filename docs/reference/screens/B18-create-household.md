# B18 · Create household

Source: screen catalogue → B18 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Create a shared household.

## Content

- Name (at most 30 characters; “unique among your households” is an application check, not a database constraint)
- Text: role as admin and what you can do afterwards

## Action

Primary action: “Create household” (`filled lg block`).

## Rules

- The creator becomes admin; afterwards the new household is active.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status (households slice)

- B18 and B19 are one component, `features/household/household-name-sheet.ts`. The name is checked on the device (not empty, at most 30 characters counted as code points) before it is sent; `HOUSEHOLD_NAME_TAKEN` appears at the field.
- After creating, the session and the household list are read again, the offline cache is cleared and S13 opens with the new, active household. Opened from B17 or from "More actions" on S13.

## Data

- `POST /api/households`

## Pane components

Pane 0.2.1: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-text-field`.

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Create household
- Button: Close
- Label: Name
- Field: input:text “e.g. Family, flatshare, The two of us“
- Button: Create household (filled)
