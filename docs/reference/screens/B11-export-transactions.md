# B11 · Export transactions

Source: screen catalogue → B11 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Export bookings as CSV or PDF.

## Content

- Year and month (taken over from S08)
- “n transactions in the export” and a filter note if applicable
- Format: `pn-segmented` CSV / PDF in a `pn-field-group`

## Action

Primary action: “Download” (`filled lg block`).

## Rules

- **Online only**: the file is produced by the API ([ADR 0004](../../adr/0004-pdf-export-in-the-backend.md)). Offline “Download” is disabled with the offline line; the export icon on S04/S08 is disabled too.
- On the phone “Share” (share sheet), otherwise “Download”.
- Export files use the user’s language for headers and number formats (CSV: UTF-8 with BOM, `;` and decimal comma in German, `,` and decimal point in English; formula-injection protection).

## Data

- `GET /api/households/:hid/bookings/export?format=csv|pdf&lang=…&…` (rate-limited, `no-store`)

## Implementation status (API)

- `GET /api/households/:hid/bookings/export` is implemented ([API reference](../api.md#savings-goals-savings-rates-bookings)): every booking of the list with the same filters, CSV or PDF, in the language of `lang`, else the account language, else `Accept-Language`, else English. The sheet should send `lang` with the active app language and the filters of S08.
- “n transactions in the export” comes from `total` of `GET /api/households/:hid/bookings` with the same filters and `pageSize=1`. More than 10,000 answer `422 EXPORT_TOO_LARGE` with `limit` and `count` (texts `errors.code.EXPORT_TOO_LARGE` exist in both languages); the sheet can disable “Download” above the limit.
- The file name is `fintrack-transactions-<year|all>[-<MM>].csv|pdf`. Too many exports answer `429 RATE_LIMITED` with `Retry-After`. A PDF can answer `503 EXPORT_BUSY` (after waiting up to 20 seconds while another PDF is built): the sheet says so and offers to try again.
- The service worker lets the download through to the API. The sheet itself, “Share” on the phone and the export icon on S04/S08 are not built yet.

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-segmented`, `pn-field-group`.

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Export transactions
- Button: Close
- Label: year
- Label: month
- Segmented: CSV PDF
- Button: Download (filled)
