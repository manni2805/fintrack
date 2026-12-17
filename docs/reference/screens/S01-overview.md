# S01 · Overview

Source: screen catalogue → S01 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                     |
| ---------------- | ------------------------------------------------------------------- |
| Route (proposal) | `/`                                                                 |
| Navigation       | Tab “Overview” (phone), first sidebar entry (desktop). Large title. |

## Purpose

State of the active household at a glance and a quick way into deposit/withdraw.

## Layout

- Header: large title “Overview” (`pn-nav-bar mode="large"`), below it the household link (“Private ⌄”, opens B17) in the `[pnSubtitle]` slot. On the right a `pn-icon-group`: bell with the unread count, “More actions” (…).
- “More actions” menu (S01m): Deposit, Withdraw, Create savings goal, Add account, View, Layout.
- Section “Key figures”: large card “Total balance · All accounts” with the amount (`pn-amount` with the string from `FormatService`) and “Oldest balance from …”; below it a `StatGroup` with “Saved” (sum of the goals, “In n savings goals”) and “Paid in” (current month, “Since 1 …”). Stacked at 320 px.
- Section “Goals coming due” with “Show all”: up to three goals by due date, each with name, date, “n days left”, progress bar (with a `label`), amount of target, percent. `pn-list-row` has no progress slot, so `ft-goal-list` composes the bar into the row's `[pnSubtitle]` slot instead of building its own row (Pane candidate “progress in a list row”). Pane clamps a subtitle to two lines, so the due line and the amounts each stay on one line and end in an ellipsis when they are too long (at 320 px in German that already happens for “10. Dezember · noch 2 Tage”); the full texts stay in the row's accessible name. Open for the owner: shorten the row content or wait for Pane. The percent is rounded down, so 100 % appears only when the target is reached.
- Section “Recent transactions” with “Show all”: five newest bookings (goal, date · source, signed amount).
- Further sections only when enabled under “View” (e.g. deposits per month, development, savings rates per month, forecast).

“More actions” menu: see catalogue S01m.

## Actions

- Bell → S18
- Deposit → B03 (no goal pre-selected)
- Withdraw → B03 with type withdrawal
- Create savings goal → B01
- Add account → B09
- View → B23, Layout → B24
- Goal row → S03, transaction → S05
- “Show all” → S02 or S08 (screen-reader label “Show all savings goals” etc.)

## Rules

- “Oldest balance from …” = oldest `balance_updated_at` of all accounts in the household (shows how current the total balance is at worst).
- Key figures show only what the household shares (`share_*`) for non-admins: without shared balances there is no total balance ([ADR 0011](../../adr/0011-household-permissions-and-isolation.md)).
- Order and visibility of the sections per user and household (B23/B24).
- Below 360 px the header actions sit above the title.

## Implementation status

- The API is built ([overview](../api.md#overview)); the page is not.
- Not built yet in the API: the data of the further sections (B23) and the preferences for view and layout (B23, B24).

## Data

- `GET /api/households/:hid/overview` (key figures, goals coming due, recent bookings in one call). “Since 1 …” comes from `paidIn.month`, the month in Europe/Berlin, not from the clock of the device. A part that is `null` is not shared with the user: its card or section is missing.
- `GET /api/me/preferences` (view/layout)

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading: skeleton (Z05). Empty: `pn-empty-state` “Welcome to FinTrack” with **one** action “Add account” (a savings goal needs an account; `pn-empty-state` allows one action) (Z08). Offline: banner with timestamp (Z01).

## Pane components

Pane 0.3.0: `pn-section-header` (heading level 2–6; “Show all” with `showAll` / `(showAllClick)`, or “Add …” `tinted sm` in the `pnAction` slot), `pn-nav-bar mode="large"` (FinTrack switches it to the compact bar on scroll), `pn-icon-group` with `button[pnIconButton]`, `pn-menu`, `pn-card`, `pn-amount` (formatted string), `pn-stat-group` / `pn-stat`, `pn-progress-bar` (with `label`), `pn-list` / `pn-list-row` (navigation through `(click)`), `pn-skeleton`, `pn-empty-state`, `pn-banner`.

FinTrack-own: household switcher in `[pnSubtitle]`, goal rows `ft-goal-list` (one `pn-list-row` per goal with icon and chevron; the `[pnSubtitle]` slot holds the due line, a `pn-progress-bar` and “saved of target”, `[pnValue]` the percent; Pane candidate “progress bar inside a list row”).

Pane candidates: progress bar inside a list row (lower confidence; until then ask Pane before building a custom row).

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Heading: Overview
- Button: Bell (count 3)
- Button: More actions
- Heading: Key figures
- Stat: Saved €6,315.00 In 5 savings goals
- Stat: Paid in €745.00 Since 1 November
- Heading: Goals coming due
- Button: Show all (plain)
- Heading: Recent transactions
- Button: Show all (plain)
- Row: Car insurance 2 days ago · Savings rate Deposit + €45.00
- Row: Emergency fund 26 November · Savings rate Deposit + €10.00
- Row: New bike 21 November Deposit + €180.00
- Row: Christmas presents 18 November · Christmas bonus (share) Deposit + €150.00

### S01m – “More actions” menu

- Menu item: Deposit
- Menu item: Withdraw
- Menu item: Create savings goal
- Menu item: Add account
- Menu item: View
- Menu item: Layout
