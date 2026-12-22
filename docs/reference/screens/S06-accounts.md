# S06 · Accounts

Source: screen catalogue → S06 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|            |                                                                                          |
| ---------- | ---------------------------------------------------------------------------------------- |
| Route      | `/accounts`                                                                              |
| Navigation | Tab “Accounts”. Large title. Badge on the tab = number of accounts with “Check balance”. |

## Purpose

The household’s accounts with their balance; entry point to all bookings.

## Layout

- Header: large title, household link in `[pnSubtitle]`, `pn-icon-group` with bell and “+” (add account).
- Section “Total balance”: card “All accounts” with the sum and “Oldest balance from …”; on desktop next to it the tiles “Accounts” (count, banks) and “Up to date”.
- List of accounts: bank logo or initials (`pn-avatar shape="square"` in `[pnIcon]`, decorative), name, bank, badge “Check balance” (`pn-badge tone="warning"`), balance.
- Row “All transactions”.
- Note: “All accounts are maintained by hand. There is no connection to online banking in this version.”

## Actions

- “+” → B09
- Account → S07
- All transactions → S08

## Rules

- “Check balance”: balance not set for more than 30 days (`balance_updated_at`; setting the same amount counts) and not ignored on S07 within the last 30 days. The shared function `needsBalanceCheck()` decides.
- The accounts are in the order they were created; a household has at most 100 (`409 ACCOUNT_LIMIT_REACHED`).
- Logo order: the household’s own logo → initials (also when the own logo does not load). Initials: the first characters of the first two words of the bank name, as Pane's `Avatar`. No bank logos are bundled with FinTrack (`CLAUDE.md`: bank logos never go into the repository). Initials use neutral tokens; a brand colour would be allowed only as logo content.

## Implementation status

- Built in `features/accounts/accounts-page.ts`. `AccountsService` (`core/accounts/`) holds the accounts of the active household; the shell reads them for the tab and its badge, the page again when it opens or the household changes.
- A member who cannot see the accounts has no tab “Accounts”, and the page shows “Not found” with a way back. The app knows this at its start from `activeMembership` of `GET /api/auth/me` ([ADR 0011](../../adr/0011-household-permissions-and-isolation.md)) and does not ask for the list. When the API answers `404` all the same, a switch was changed meanwhile: the tab goes and the rights are read again.
- “+” and “Add account” in the empty state exist only for users who may create accounts ([ADR 0011](../../adr/0011-household-permissions-and-isolation.md)).
- An account without a bank shows the icon of its type instead of initials, and the type instead of the bank name.
- “Up to date” counts the balances set within the last 30 days, also when the reminder of an older one is ignored.
- The row “All transactions” ([S08](S08-all-transactions.md)) is there once something was booked (`GET …/bookings/years` is not empty), for members who can see the savings goals.
- The bell (`ft-notification-bell` in `features/notifications/`) is the first icon of the header’s `pn-icon-group`; every button of the group is `variant="plain"`, as Pane’s IconGroup asks. Its badge is the unread count (“9+” from ten), its name says it (“Notifications, 3 unread”), and it opens [S18](S18-notifications.md), whose Back returns here with the focus on the bell.
- The logos come from `BanksService` (`core/banks/`), which reads the banks of the household once for all pages, not per row. Without that answer, without the picture and offline the rows show the initials, and nothing else changes.

## Data

- `GET /api/households/:hid/accounts`, `GET /api/households/:hid/bookings/years`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Empty: “No accounts yet” with “Add account” (Z10).

## Pane components

Pane 0.3.0: `pn-nav-bar mode="large"` (FinTrack switches it to the compact bar on scroll), `pn-card`, `pn-amount`, `pn-stat`, `pn-list` / `pn-list-row`, `pn-avatar shape="square"` for the bank logo (own logo or initials; decorative in `[pnIcon]` with `[initials]`, see [foundations](_foundations.md)), `pn-badge`.

FinTrack-own: household switcher.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Heading: Accounts
- Button: Bell (count 3)
- Button: Add account
- Heading: Total balance
- Row: ING Savings account ING Check balance €8,450.00
- Row: Checking account Sparkasse €2,340.12
- Row: Depot Trade Republic €1,230.55
- Row: Piggy bank Cash €180.00
