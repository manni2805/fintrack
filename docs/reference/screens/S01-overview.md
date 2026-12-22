# S01 · Overview

Source: screen catalogue → S01 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|            |                                                                     |
| ---------- | ------------------------------------------------------------------- |
| Route      | `/`                                                                 |
| Navigation | Tab “Overview” (phone), first sidebar entry (desktop). Large title. |

## Purpose

State of the active household at a glance and a quick way into deposit/withdraw.

## Layout

- Header: large title “Overview” (`pn-nav-bar mode="large"`), below it the household link (“Private ⌄”, opens B17) in the `[pnSubtitle]` slot. On the right a `pn-icon-group`: bell with the unread count, “More actions” (…).
- “More actions” menu (S01m): Deposit, Withdraw, Create savings goal, Add account, View, Layout.
- Section “Key figures”: large card “Total balance · All accounts” with the amount (`pn-amount` with the string from `FormatService`) and “Oldest balance from …”; below it a `StatGroup` with “Saved” (sum of the goals, “In n savings goals”) and “Paid in” (current month, “Since 1 …”). Stacked at 320 px.
- Section “Goals coming due” with “Show all”: up to three goals by due date, each with name, date, “n days left”, progress bar (with a `label`), amount of target, percent. `pn-list-row` has no progress slot, so `ft-goal-list` composes the bar into the row's `[pnSubtitle]` slot instead of building its own row (Pane candidate “progress in a list row”). Pane clamps a subtitle to two lines, so the due line and the amounts each stay on one line and end in an ellipsis when they are too long (at 320 px in German that already happens for “10. Dezember · noch 2 Tage”); the full texts stay in the row's accessible name. Open for the owner: shorten the row content or wait for Pane. The percent is rounded down, so 100 % appears only when the target is reached.
- Section “Recent transactions” with “Show all”: five newest bookings (goal, date · source, signed amount).
- Further sections, only when switched on under “View” (B23), in this order:
  - “Deposits per month”: two bar charts below each other, “Deposits” and “Withdrawals”, for the last six months.
  - “Saved over time”: a line chart of what was saved at the end of each of the last twelve months; an amount can be below zero.
  - “Savings rates per month”: the total of the active savings rates converted to one month and a row per savings goal, which opens S03.
- “Nothing selected” with “View” when no section is left on the page.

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

- Built in `features/overview/overview-page.ts` (`/`, loaded when it is first opened); it is the start page after sign-in, the first tab on the phone and the first sidebar entry for every member. `OverviewService` (`core/overview/`) holds the answer of `GET /api/households/:hid/overview` for the active household; the page shows nothing else and reads it again when it opens, after the household is switched, when the rights change (after a `403`/`404` and back in the foreground), after an action of the menu, after a booking from B03/B04 (also one that found its goal changed meanwhile), and when “Undo” brings a booking back. Changes of savings rates on other pages are seen the next time the page opens. A `404` shows the toast that the household is gone, reads the households again and stays on the start page.
- A `null` part leaves its card or section out. Whether nothing is shared, whether there are accounts and what the menu offers comes from `facts`, which does not depend on the switches of B23; if every fact is `null`, `pn-empty-state` says that nothing is shared with the user yet (text only). With `facts.accountCount` 0 the page shows “Welcome to FinTrack” with “Add account” (B09) for members who may add accounts.
- “More actions” (S01m) lists Deposit and Withdraw (with the right to book, at least one goal, Withdraw only when something is saved), Create savings goal (with the right and an account), Add account (with the right) and View (always, also offline, where the sheet says that it cannot save); beside the welcome or “nothing shared” there is no button. Deposit and Withdraw open B03/B04 without a goal and are disabled offline, as on S03 (the offline banner says why); a goal that is reached opens B08 there.
- “Oldest balance from …” is formatted like the balance dates on S06; “Since 1 …” comes from `paidIn.month`. A goal row opens S03, a transaction S05 (“Back” returns to the row); “Show all” opens S02 or S08 (screen-reader labels “Show all savings goals”, “Show all transactions”). A section that is switched on stays when it has no entries and says “No data yet”, without “Show all”.
- Loading: `pn-skeleton` after the loading delay; a failed first read shows the load problem with “Retry”; offline the last answer stays with the offline banner. Its timestamp is missing because the offline cache does not exist yet.
- The bell (`ft-notification-bell` in `features/notifications/`) is the first icon of the header’s `pn-icon-group`; every button of the group is `variant="plain"`, as Pane’s IconGroup asks. Its badge is the unread count (“9+” from ten), its name says it (“Notifications, 3 unread”), and it opens [S18](S18-notifications.md), whose Back returns here with the focus on the bell.
- “View” opens [B23](B23-view-overview.md) (`view-sheet.ts`). When it closes, the focus is on “…” again, also if it was opened from “Nothing selected”, whose button is gone then.
- The charts (`deposits-section.ts`, `saved-section.ts`) are `pn-bar-chart` and `pn-line-chart`. Their code is loaded with `@defer` only when the section is shown and has something to draw; the room is reserved. Screen readers get the same numbers as a table (part of Pane’s charts). Pane stacks several series in one bar, tells them apart by colour only and adds them up, so deposits and withdrawals are two charts, each with its own axis (Pane candidate: grouped bars). A month of an earlier year is named with two digits, “Dez ’26”, as Pane cuts longer names below the bars on a small phone.
- The total of “Savings rates per month” is rounded once by the API and can differ by some cents from the sum of the rows.
- Not built yet: “Layout” (B24).
- Not built yet in the API: the preferences for the layout (B24). “Forecast” is open: what it shows is not decided, so neither the API nor the list of sections has it.

## Data

- `GET /api/households/:hid/overview` (the key figures and every section that is switched on, in one call; `sections` says which those are). “Since 1 …” comes from `paidIn.month`, the month in Europe/Berlin, not from the clock of the device. A part that is `null` is not shared with the user or switched off: its card or section is missing.
- `PATCH /api/me/preferences` (`pageViews`, from B23; the layout follows)

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading: skeleton (Z05). Empty: `pn-empty-state` “Welcome to FinTrack” with **one** action “Add account” (a savings goal needs an account; `pn-empty-state` allows one action) (Z08). Everything switched off: `pn-empty-state` “Nothing selected” with “View”. Offline: banner with timestamp (Z01).

## Pane components

Pane 0.3.0: `pn-section-header` (heading level 2–6; “Show all” with `showAll` / `(showAllClick)`, or “Add …” `tinted sm` in the `pnAction` slot), `pn-nav-bar mode="large"` (FinTrack switches it to the compact bar on scroll), `pn-icon-group` with `button[pnIconButton]`, `pn-menu`, `pn-card`, `pn-amount` (formatted string), `pn-stat-group` / `pn-stat`, `pn-progress-bar` (with `label`), `pn-list` / `pn-list-row` (navigation through `(click)`), `pn-skeleton`, `pn-empty-state`, `pn-banner`, `pn-bar-chart`, `pn-line-chart`.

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
