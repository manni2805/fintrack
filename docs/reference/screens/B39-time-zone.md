# B39 · Time zone

Not in the screen catalogue or the prototype; made for the time zone of a household ([ADR 0032](../../adr/0032-time-zone-per-household.md)). It follows B18 and the lists of S32.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop), opened with `PnSheet.open()` from the row “Time zone” on [S13](S13-household.md). Closed by X, swipe or a tap outside.

## Purpose

Choose which day is today in the household.

## Content

- Text: what the time zone decides, and that what is already booked stays.
- Search over all places: by the name of the place in the language of the app, its region, its IANA name or its distance from UTC, without regard to case and accents. The results stand under their regions, at most 50; a line says so when there are more. No result: empty state.
- Without a search: “Suggestions” with the time zone the household has, the one of the device and Berlin, then “Region” (`pn-select`, starts with the region of the household) and the places of that region.
- Each place: name and distance from UTC now, for example “Tokyo” and “UTC+9”. The chosen one has a tick.

## Action

Primary action: “Save time zone” (`filled lg block`), disabled until another place is chosen.

## Rules

- Only admins, also in the private household. Everybody else sees the time zone on S13.
- Choosing a row does not save: the time zone decides when savings rates are booked. Nothing is booked at the moment of the change.
- The list is the one of the browser (`Intl.supportedValuesOf('timeZone')`) with UTC and the time zone of the household. Browsers know only the English IANA names, some of them old; `timeZone.city` in the translation files has the usual name where it differs (“Wien”, “Kyiv”).
- Offline: the primary action is disabled, with the offline line above it. Saving failed: `pn-banner tone="danger"` “Not saved”, the choice is kept. Session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5). Household gone (404): a toast, and the sheet closes.

## Implementation

- `features/household/time-zone-sheet.ts`; the list, the names and the search are in `core/time-zone/time-zones.ts`. The rows are `ft-choice-list`: one tab stop per list, arrow keys inside it.
- After saving, the households are read again, so every “today” in the app follows at once.

## Data

- `PATCH /api/households/:hid` (`timeZone`)

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `pn-search-field`, `pn-select`, `pn-list` / `pn-list-row` (in `ft-choice-list`), `pn-empty-state`, `pn-banner`, `button[pnButton]`, `PnSheetOffline`.
