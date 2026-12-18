# 0004 – E4: PDF export in the backend, export online-only

- Status: accepted
- Date: 2026-12-07
- Deciders: the owner

## Context and problem statement

Users export transactions as CSV and PDF (B11) and an annual exemption report (B16). The groundwork suggested a headless browser or printing in the browser, and also claimed that export works offline. Where are export files produced?

## Considered options

1. Print in the browser
2. Headless browser (Playwright/Chromium) in the API container
3. A lightweight PDF library in the backend; CSV in the backend as well

## Decision outcome

Chosen option: "lightweight PDF library in the backend", because it keeps the API image small, avoids a browser runtime in production and gives the same file on every device.

- CSV and PDF are produced by the API, in the user's language (`lang` parameter, then `user_preferences.language_code`, then `en`). The library is chosen in [ADR 0016](0016-pdf-library.md).
- CSV: UTF-8 with BOM, `;` and decimal comma for German, `,` and decimal point for English; cells starting with `=`, `+`, `-`, `@`, tab or carriage return are prefixed with `'` (formula injection).
- Responses: `Content-Disposition: attachment`, `Cache-Control: no-store`; the service worker never caches exports. Exports are rate-limited and written as an audit event.
- **Export is online-only.** Offline the export action is disabled with the offline hint, like every other action that needs the server.

### Consequences

- Good: no headless browser; deterministic files; one implementation for both languages.
- Bad: charts in a PDF must be drawn with the PDF library (simple bars and lines) if the annual report ever becomes a PDF.
- Bad: no export without a connection (the groundwork promised it; the screens are corrected).

## Implementation

Implemented on 2026-12-18 for the transactions (B11) as `GET /api/households/:hid/bookings/export` ([API reference](../reference/api.md#savings-goals-savings-rates-bookings)); B16 follows with the exemption screens.

- The language is `lang`, then `user_preferences.language_code`, then `Accept-Language`, then `en` – the rule of the mails.
- CSV also uses CRLF line ends and RFC 4180 quoting; amounts are signed with two decimals, without thousands separator or currency sign, dates are `YYYY-MM-DD`. The `'` prefix applies to text cells only (savings goal, account, note, the name of who made the booking): a prefixed negative amount would become text in a spreadsheet.
- At most 10,000 bookings per export (`422 EXPORT_TOO_LARGE` with `limit` and `count`). Rate limits: per account 10 a minute and 60 an hour, per client address 30 in 15 minutes. The audit event is `bookings.exported` with format and number of rows, never the filter.
- The service worker excludes `/api/**` from its navigation URLs, so a download link is never answered with the app ([ADR 0014](0014-offline-read-only.md)).

## More information

- Screens: [B11](../reference/screens/B11-export-transactions.md), [B16](../reference/screens/B16-export-annual-report.md), [S08](../reference/screens/S08-all-transactions.md), [states](../reference/screens/states.md)
