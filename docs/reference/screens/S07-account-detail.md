# S07 · Account detail

Source: screen catalogue → S07 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|            |                                                                                |
| ---------- | ------------------------------------------------------------------------------ |
| Route      | `/accounts/:id`                                                                |
| Navigation | Sub-page in the Accounts tab; title = account name; `pn-icon-group` (bell, …). |

## Purpose

One account: keep the balance up to date, see its savings goals and bookings.

## Layout

- `pn-banner tone="warning"` “Check balance” (when older than 30 days) with `action` “Change balance” and `secondaryAction` “Ignore”.
- `pn-card` “Balance” with the amount and “Last changed …”; below it the primary action “Change balance”.
- Section “Details”: account type with its icon, bank with its logo or initials (as on [S06](S06-accounts.md)); a long name of a bank stands below “Bank” and wraps.
- Section “Savings goals using this account”: per goal saved of target. Missing for a member who cannot see the goals.
- Section “Recent transactions” with “Show all”.
- Which of these sections are there is chosen under “View” (B23), all by default; the warning “Check balance” is no section and always there. With every section switched off: “Nothing selected” with “View”.

## Actions

- Change balance → B10
- … → Edit account (B09 in edit mode), Change balance (B10), View (B23), Layout (B24), Delete account (`PnDialog.confirm()`; owner or admin only)
- Savings goal → S03
- Show all → S08 filtered to the account

## Rules

- “View” and “Layout” in the menu apply to all account pages (decision 29 Nov 2026).
- An account can only be deleted when no savings goal points to it; otherwise the API answers `409 ACCOUNT_HAS_GOALS`, without the goals, because the owner may not be allowed to see them. The dialog lists the goals to move from `GET /api/accounts/:id/goals`; on a `404` there it only says that savings goals use the account. Deleting is final, without undo.
- “Ignore” stores `attention_ignored_at`: no “Check balance” for another 30 days. Setting the balance ends it.
- Changing the account itself (name, settings) and deleting it only for the account’s owner or an admin; setting the balance and “Ignore” for the owner, an admin or members with `can_edit` while balances are shared; `ownedByMe` says whether the user is the owner, nobody sees who else is ([ADR 0011](../../adr/0011-household-permissions-and-isolation.md)).

## Implementation status

- Built in `features/accounts/account-page.ts`; `AccountActions` opens the sheets and says in a toast how an action ended.
- An account of another household makes that household active first (online only). Switching the household while the page is open leads to S06.
- “More actions” lists only what the user may do. “View” is there for everybody, as it changes only what they see themselves. A member who may only view still sees the warning “Check balance”, without its actions.
- A savings goal opens [S03](S03-savings-goal-detail.md), a booking opens [S05](S05-transaction.md). The page is read again when a deleted booking comes back (“Undo”).
- Goals and bookings are left out, and not asked for, when the goals are not shared with the user; also when the API answers `404` for them.
- Deleting while savings goals use the account: the dialog lists the goals the user can see; without any it says to ask a manager.
- “Show all” opens [S08](S08-all-transactions.md) with this account chosen; it is missing without transactions.
- The header has the bell first and “More actions” after it, also for a member who may only view (with “View” alone). Back on [S18](S18-notifications.md) leads here again.
- “View” opens [B23](B23-view-overview.md) with “Balance”, “Details”, “Savings goals using this account” and “Recent transactions”, the last two only for a member who can see the goals. The choice applies to all accounts of the household. Until it is known (`PageViewsService`) the page shows no section, only its loading state; if it cannot be read, all of them. Without “Balance” the button “Change balance” is gone as well; the action stays in “More actions” and in the warning.
- Not built yet: “Layout” (B24) and charts of the balance.

## Data

- `GET /api/accounts/:id`, `GET /api/accounts/:id/goals`, `GET /api/households/:hid/bookings?accountId=…&pageSize=5`
- `PUT /api/accounts/:id/balance`
- `POST /api/accounts/:id/attention/ignore`
- `GET /api/me/preferences` → `pageViews[householdId].account`, the sections that are switched on

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-section-header` (heading level 2–6; “Show all” with `showAll` / `(showAllClick)`, or “Add …” `tinted sm` in the `pnAction` slot), `pn-nav-bar mode="inline"`, `pn-banner` (`action`, `secondaryAction`), `pn-card`, `pn-amount`, `button[pnButton]`, `pn-list` / `pn-list-row`, `pn-avatar shape="square"` for the bank logo, `pn-menu`, `PnDialog.confirm()`.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Savings account
- Button: Bell (count 3)
- Button: More actions
- Banner: Check balance The balance has not been changed for more than 30 days. Check whether it is still correct. Update balance Ignore
- Button: Update balance (filled)
- Heading: Details
- Row: Account type Savings account
- Row: Bank ING
- Heading: Savings goals using this account
- Row: Holiday Portugal €1,630.00 of €2,400.00
- Row: Emergency fund €2,860.00 of €10,000.00
- Heading: Recent transactions
- Button: Show all (plain)
- Row: Emergency fund 26 November · Savings rate Deposit + €10.00
- Row: Emergency fund 15 November · Savings rate Deposit + €150.00
- Row: Emergency fund 12 November · Savings rate Deposit + €10.00
- Row: Holiday Portugal 1 November · Savings rate Deposit + €200.00
