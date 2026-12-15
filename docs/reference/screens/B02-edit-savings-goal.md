# B02 · Edit savings goal

Source: screen catalogue → B02 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Edit a savings goal.

## Content

- as B01, pre-filled
- `pn-banner tone="info"` “Previous deposits are kept.”
- when repeating, hint “After the payout, the goal automatically restarts at €0.00.”

## Action

Primary action: “Save changes” (`filled lg block`).

## Rules

- Only changed fields are sent. A member who cannot see the accounts (`accountId` is `null`) gets no account field and can edit the rest.
- Target below the saved amount → the goal counts as reached immediately.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- Built in `features/goals/goal-sheet.ts`, the sheet of [B01](B01-create-savings-goal.md). “Save changes” is disabled until something differs. A goal with a target date opens with “Choose date” and that date.

## Data

- `PATCH /api/goals/:id`

## Pane components

as B01, plus `pn-banner`.

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Edit savings goal
- Button: Close
- Banner: Previous deposits are kept.
- Label: Name
- Field: input:text “e.g. Holiday Portugal“
- Label: Icon
- Label: Target amount
- Field: input:text “0,00“
- Label: Account
- Field: select:select-one
- Label: Target date
- Chip: 3 months
- Chip: 6 months
- Chip: 12 months
- Chip: Choose date
- Chip: No target date
- Label: Due on
- Field: input:date
- Label: Repeat
- Field: select:select-one
- Banner: After the payout, the goal automatically restarts at €0.00.
- Button: Save changes (filled)
