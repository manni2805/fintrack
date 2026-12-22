# B01 · Create savings goal

Source: screen catalogue → B01 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Create a new savings goal.

## Content

- Name (required)
- Icon (swipeable row, from 840 px wrapped; the selected one is scrolled into view on open; FinTrack-own icon picker with radio semantics)
- Target amount
- Account (hint “This is where the money for this goal is kept.”)
- Target date: chips 3 / 6 / 12 months, Choose date, No target date, in a `pn-field-group` (FinTrack keeps one selected value, because `pn-chip` toggles on its own); “Due on” (`pn-date-field`) appears with “Choose date”
- Repeat (Don’t repeat, Weekly … Yearly, Custom “Every n days/weeks/months/years”) in a `pn-field-group`

## Action

Primary action: “Create savings goal” (`filled lg block`).

## Rules

- Name of at most 60 characters, unique within the household without regard to case (`GOAL_NAME_TAKEN` at the field).
- Target amount from €0.01 to €999,999,999.99.
- The account is one of S06; a goal needs one. If it is gone or no longer visible when saving, the field shows `ACCOUNT_UNKNOWN`.
- The target date can be in the past. A goal can repeat without a target date; “Custom” repeats every 1 to 999 units.
- The device creates the id when the sheet opens, as in [B09](B09-add-account.md).
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- Built in `features/goals/goal-sheet.ts` for creating and editing, with `due-date-field.ts` and `repeat-field.ts`.
- The icon is “Target” at first, the date “No target date” and the repeat “Don’t repeat”. The account is chosen only when the household has exactly one; otherwise the field asks for it.
- “3 months” counts calendar months from today in the household; a day that the month does not have becomes its last one. The day stands below the chips. “Choose date” starts from the day of the last chip; a date from 2000 to 2199 is accepted.
- “Custom” starts with every 1 month.
- “Target date” is a `pn-field-group` around the chips, which wrap so that every choice is in view. “Repeat” and “Due on” bring their own label, so they need no group (Pane `FieldGroup`).
- After a failed submit the focus goes to the first field with an error, for the icon to the chosen one, for the target date to the first chip or the date field, for “Custom” to the number ([error focus](_foundations.md)).
- `ACCOUNT_UNKNOWN` also reads the accounts again. `CLIENT_ID_OUT_OF_WINDOW` and `ID_CONFLICT` as in [B09](B09-add-account.md).

## Data

- `POST /api/households/:hid/goals`

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-text-field`, `pn-chip` (single choice kept by FinTrack), `pn-field-group`, `pn-date-field`, `pn-select`.

FinTrack-own: amount field `ft-amount-field` (a form control around `pn-text-field` with `inputmode="decimal"` and “€” as `prefix` in English or `suffix` in German; the value is whole cents parsed by `parseAmountToCents()`; required, minimum and maximum are Angular validators in cents on the control, and the field shows their messages once touched; live hint in `hint`). FinTrack-own: icon picker `ft-icon-picker` (a radio group of icon buttons with arrow keys, Home and End, inside a `pn-field-group` like `pn-radio-group`).

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Create savings goal
- Button: Close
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
- Button: Create savings goal (filled)
