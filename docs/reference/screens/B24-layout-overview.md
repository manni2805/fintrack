# B24 · Layout (overview)

Source: screen catalogue → B24 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Change the order of the visible sections.

## Content

- Text “Drag the sections by the handle to the position you want. …”
- List with drag handles

## Action

Primary action: “Done” (`filled lg block`).

- “Reset” (`tinted`, `lg block`).

## Rules

- Only visible sections; keyboard: arrow keys on the handle.
- Reordering is deferred (owner decision of 2026-12-07) until Pane has a reorderable list.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Data

- `PATCH /api/me/preferences` (pageLayouts, merged per household and page)

## Pane components

Pane 0.2.1: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-list` / `pn-list-row`.

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

Pane candidate: reorderable `pn-list` / drag handle for `pn-list-row` with keyboard support (deferred by the owner).

## Elements in the prototype (English UI)

- Heading: Layout
- Button: Close
- Row: Key figures
- Row: Goals coming due
- Row: Recent transactions
- Button: Reset (tinted)
- Button: Done (filled)
