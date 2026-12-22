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
- The service worker lets the download through to the API.

## Implementation status (web)

- `ExportSheet` in `features/bookings/export-sheet.ts`, opened with `PnSheet.open()` by `ft-export-button`, the “Export” icon (`download`, plain) after the bell in the `pn-icon-group` of [S08](S08-all-transactions.md) and [S04](S04-savings-goal-transactions.md). The icon is left out while the filters are not known and when nothing was booked at all, like the filters; offline it is disabled and names the page's offline banner with `aria-describedby`.
- The filters come from the page and cannot be changed in the sheet. A `pn-list` sums them up with one labelled row per filter: on S08 year and month (“All” without one), then account, savings goal, savings rate (named as in the filter) and type when they are set; on S04 the savings goal, the cycle that is open and the type. Long values (several months, long names) wrap in the value of the row. S04 exports the cycle that is open, else every booking of the goal with all its cycles.
- “n transactions in the export” is read when the sheet opens online (`pageSize=1`), with a skeleton after a second, and announced politely (`role="status"`). Without the number the file can still be made.
- Format: `pn-segmented` CSV / PDF in a `pn-field-group`, PDF first; the choice is not remembered.
- The primary action fetches the file through the app's HTTP client (session, re-login D02, problems; the problem+json of a file request is read from its body) with the filters, `format` and `lang` = the language of the app. `FileDelivery` then hands it over: on a device whose main pointer is coarse and whose browser can share the file (`navigator.canShare({ files })`) the system share sheet, and the button says “Share”; cancelling it leaves the sheet open, a refusal of the browser (e.g. the tap was too long ago) downloads it instead. Otherwise a temporary `<a download>` with an object URL saves it under the name of `Content-Disposition` (else `fintrack-transactions.<format>`); the URL is revoked 30 seconds later. The CSP needs no change: a download link is no fetch, and `blob:` is not needed for it.
- Then the sheet closes, the toast “Export ready” follows, and Pane gives the focus back to the icon. Pane puts the focus on the first control of the sheet (Close); the dialog is named by its title.
- With 0 transactions the button is disabled and names “There are no transactions for this filter.” (an info banner above it); nothing is sent. If the number could not be read, the file can still be asked for. The icon stays on the page.
- Above 10,000 the button is disabled and names the text of `EXPORT_TOO_LARGE` (a warning banner above it); nothing is sent. `422 EXPORT_TOO_LARGE`, `429 RATE_LIMITED` (with the waiting time of `Retry-After`) and `503 EXPORT_BUSY` show their text in a danger banner above the button, which stays usable for another try and gets the focus back. While the file is fetched the button is busy and the sheet cannot be sent twice. Offline: the offline line and the disabled button.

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
