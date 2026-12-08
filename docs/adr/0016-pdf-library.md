# 0016 – PDF library for the backend

- Status: accepted
- Date: 2026-12-08
- Deciders: the owner (accepted on 2026-12-08); proposal by Claude Code

## Context and problem statement

[ADR 0004](0004-pdf-export-in-the-backend.md) moves PDF export into the API without a headless browser. The PDFs are transaction lists (tables over several pages, with the header row repeated) and possibly the annual exemption report (summary, tables, simple bars). Text is German and English, with umlauts, `€`, `ß` and the narrow no-break space (U+202F) of German amounts. Which library?

Requirements: no browser engine; Node and ESM; small; maintained; license compatible with AGPL-3.0-or-later; embeds a Unicode font; tables with page breaks.

## Considered options

Data from the npm registry on 2026-12-08.

| Library                        | Version (last release) | License | Unpacked size           | Tables                                         | Unicode fonts                             | Notes                                                                                                               |
| ------------------------------ | ---------------------- | ------- | ----------------------- | ---------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **pdfkit**                     | 0.21.0 (2026-11-20)    | MIT     | 4.8 MB                  | built-in `table()`                             | TTF, OTF, WOFF, WOFF2 via fontkit, subset | imperative API; few dependencies (fontkit, linebreak, fflate, png-js, @noble/*, all MIT); releases every few months |
| **pdfmake**                    | 0.3.16 (2026-12-04)    | MIT     | 12.1 MB + pdfkit        | declarative, header rows repeat, column widths | via pdfkit                                | layer on top of pdfkit; JSON document definition is easy to unit-test; ships Roboto in a virtual file system        |
| jsPDF                          | 4.2.1 (2026-03-17)     | MIT     | 30.2 MB                 | only with the `jspdf-autotable` plugin         | TTF only, converted to base64 files       | browser-first; Node use is secondary                                                                                |
| pdf-lib                        | 1.17.1 (2022-05-12)    | MIT     | 19.5 MB                 | none                                           | via fontkit                               | not maintained since 2022; low-level                                                                                |
| pdfme (`@pdfme/generator`)     | 6.2.8 (2026-12-02)     | MIT     | small, + a pdf-lib fork | template-based                                 | via fontkit                               | designed for fixed templates (forms, labels), not for long lists                                                    |
| Headless Chromium (Playwright) | –                      | –       | hundreds of MB          | HTML                                           | system fonts                              | excluded by E4                                                                                                      |

## Decision outcome

Chosen option: **pdfkit 0.21.0**, pinned exactly, because it is the smallest maintained option, has the fewest dependencies, embeds and subsets Unicode fonts (including WOFF2) and now has tables built in. pdfmake would be the engine underneath anyway; its declarative layer is convenient but triples the size.

The export pull request starts with a spike that renders a three-page German transaction list with a repeated header row, right-aligned amounts with U+202F and a footer with page numbers. If pdfkit's tables cannot repeat the header row cleanly, a new ADR supersedes this one with **pdfmake** (same license and engine, more mature table layout).

Font: a font with full Latin coverage, embedded and subset. Preferred is Geist from the pinned Pane package (`@manni2805/pane/fonts/Geist-Variable.woff2`, OFL-1.1) so exports match the app; whether pdfkit embeds the variable font with correct weights is part of the spike. Otherwise a static OFL font is added as a pinned dependency (never committed font files).

### Consequences

- Good: no browser in the API image; MIT license compatible with AGPL; one dependency tree.
- Bad: tables and page layout are code, not HTML/CSS; charts must be drawn as simple shapes.

## More information

- npm: `pdfkit`, `pdfmake`, `jspdf`, `pdf-lib`, `@pdfme/generator` (versions, licenses and sizes as of 2026-12-08)
