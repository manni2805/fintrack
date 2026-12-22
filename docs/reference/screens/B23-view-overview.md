# B23 · View (overview, account and tax exemption)

Source: screen catalogue → B23 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Show or hide sections of a page: the overview [S01](S01-overview.md), the account pages [S07](S07-account-detail.md) or the tax exemption [S09](S09-tax-exemption.md).

## Content

- Text “Choose what appears on the overview. The selection applies only to you and the household “Private”.”, on S07 “Choose what appears on the account pages. …”, on S09 “Choose what appears on the tax exemption page. …”.
- One switch per section, in the order of the page, with a line that says what the section shows. A section the household does not share with the user is not offered: without the savings goals only “Key figures” is left, and “Savings rates per month” needs the right to see the savings rates. On S07 a member who cannot see the savings goals is offered “Balance” and “Details”.

| Page | Section (stored name)                      | Line                                         |
| ---- | ------------------------------------------ | -------------------------------------------- |
| S07  | Balance (`balance`)                        | Current balance and last change              |
| S07  | Details (`details`)                        | Account type and bank                        |
| S07  | Savings goals using this account (`goals`) | Assigned savings goals                       |
| S07  | Recent transactions (`recentBookings`)     | The five newest transactions of this account |
| S09  | Distribution (`distribution`)              | Allowance spread across your banks           |
| S09  | Usage (`usage`)                            | Total share used                             |
| S09  | Orders (`orders`)                          | Exemption orders per bank                    |

## Action

Primary action: “Done” (`filled lg block`).

- “Reset” (`tinted`, `lg block`) sets the switches to the defaults; it is saved with “Done” like any other change.

## Rules

- Applies per user and household; on S07 to all accounts of the household, on S09 to every year and holder. Everybody who can open the page can choose, also a member who may only view, and on S09 in a shared household.
- Sections of the overview without data show the hint “No data yet”.
- With every section switched off the page says “Nothing selected” and offers “View”.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Data

- S01: what is switched on comes from `sections` of the overview that is on the screen, so the sheet opens without a request; what is shared comes from its `facts` and the rights of the member. `GET /api/me/preferences` → `pageViews[householdId].home` has the same choice.
- S07 and S09: `GET /api/me/preferences` → `pageViews[householdId].account` and `.exemption`, which the page has read before it shows a section.
- `PATCH /api/me/preferences` with `{ pageViews: { [householdId]: { <page>: { … } } } }`: only the sections that change, so a change from another device stays. After “Reset” `<page>` is `null`, or every section if the user changed one afterwards. Fields and errors: [API](../api.md#visible-sections).

## Implementation status

- Built in the API: the choice per user, household and page, and the data of the sections in the [overview](../api.md#overview). Sections of the overview, in this order: `keyFigures`, `goalsDue`, `recentBookings` (on by default), `depositsPerMonth`, `savedOverTime`, `ratesPerMonth` (off by default); list and defaults are `HOME_SECTIONS` and `DEFAULT_PAGE_VIEWS` in `packages/shared`.
- Built in the web app: one sheet for all pages, `features/view/view-sheet.ts`, opened by `ViewActions` from “…” of the page and from the page itself when nothing is selected (`ft-nothing-selected`). “Done” without a change only closes. After saving, the sheet reads the overview (S01) or the choice (S07, S09) again and then closes, so the page shows the new sections at once and the device keeps them for offline reading. After a lost answer the sections that were sent are sent again with the next “Done”, even if they were switched back, and closing the sheet reads the same again. If the household is gone, the sheet closes with a toast; a switch of the household or the end of the session closes it too.
- `PageViewsService` (`core/page-views/`) holds the choice in memory until the session ends. It is read when such a page opens, after a switch of the household, in the foreground and when FinTrack can be reached again; offline it comes from the device ([ADR 0028](../../adr/0028-offline-cache-in-the-app.md)). A page shows no section before it is known; if it cannot be read, the defaults.
- Not built yet: “Hide previous years” and the row “Annual review” of S09, and the charts of S07. The section “Forecast” is open: what it shows is not decided. “Layout” is [B24](B24-layout-overview.md).

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-list` / `pn-list-row` with `pn-switch`.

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
