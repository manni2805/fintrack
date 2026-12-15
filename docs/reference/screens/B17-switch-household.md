# B17 · Switch household

Source: screen catalogue → B17 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop). The household switcher `ft-household-switcher` presents it as a declarative `<pn-sheet [open]>` instead of `PnSheet.open()`, so its rows and title follow the household list and a language switch while it is open. Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Switch the active household.

## Content

- List of households: name, “Only for you” or “3 members · Manager”, tick on the active one (`pn-list-row` with `selected` and a tick in `[pnTrailing]`). Members who are not admins see only the count (“2 members”). Choosing the active household again only closes the sheet.

## Action

No primary action.

- “Create household” (`tinted`, `lg block`) → B18.

## Rules

- Switching clears the data cache and reloads everything; blocked offline (the rows do not switch, offline line).
- The active household is stored per user.
- Offline: the rows and “Create household” are disabled (the rows are `pn-list-row` with `disabled`: faded, no click or focus, still readable), with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status (households slice)

- The sheet is `ft-household-switch-sheet` (`building-blocks/household-switcher/`), used by the sidebar switcher and by the card on S13. It reads `GET /api/households` each time it opens (the session knows no member counts); until the answer arrives the rows show the role only.
- Deviation: a switch that fails is reported with a toast, not with a "Not saved" banner, because the sheet closes when a row is chosen. A `404` (household gone) says so and reads the households again. Offline nothing is sent and a toast says why.
- The phone has no switcher in a header yet; there it is reached through More → Household → "Switch household".

## Data

- `GET /api/households`
- `PATCH /api/me/preferences` (activeHouseholdId)

## Pane components

Pane 0.3.0: declarative `pn-sheet` with the `[pnActions]` slot, `button[pnButton]` (`lg block`), `pn-list` / `pn-list-row` (`selected`, tick in `[pnTrailing]`).

FinTrack-own: household switcher (`ft-household-switcher`, which contains this sheet).

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled “Create household” points at it with `aria-describedby` (the disabled rows are named unavailable by Pane; the line next to them gives the reason).

## Elements in the prototype (English UI)

- Heading: Switch household
- Button: Close
- Row: Private Only for you
- Row: The two of us 3 members · Manager
- Button: Create household (tinted)
