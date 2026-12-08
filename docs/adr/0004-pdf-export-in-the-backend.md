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

## More information

- Screens: [B11](../reference/screens/B11-export-transactions.md), [B16](../reference/screens/B16-export-annual-report.md), [S08](../reference/screens/S08-all-transactions.md), [states](../reference/screens/states.md)
