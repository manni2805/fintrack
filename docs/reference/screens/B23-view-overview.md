# B23 · View (overview)

Source: screen catalogue → B23 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Show or hide sections of the overview (or account/exemption page).

## Content

- Text “Choose what appears on the overview. The selection applies only to you and the household “Private”.”
- Groups with one switch per section (key figures, goals coming due, recent transactions, charts …)

## Action

Primary action: “Done” (`filled lg block`).

- “Reset” (`tinted`, `lg block`).

## Rules

- Applies per user and household; sections without data show the hint “No data yet”.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Data

- `PATCH /api/me/preferences` (pageViews, merged per household and page)

## Pane components

Pane 0.2.1: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-list` / `pn-list-row` with `pn-switch`.

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: View
- Button: Close
- Row: Key figures Total balance, savings and deposits this month
- Row: Goals coming due Next goals with progress
- Row: Recent transactions The five newest transactions
- Row: Deposits per month The last six months compared
- Button: Reset (tinted)
- Button: Done (filled)
