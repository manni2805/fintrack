# S03 · Savings goal detail

Source: screen catalogue → S03 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------- |
| Route (proposal) | `/goals/:id`                                                                                            |
| Navigation       | Sub-page in the Savings goals tab; compact bar with Back, title = goal name, `pn-icon-group` (bell, …). |

## Purpose

One savings goal in detail: progress, key data, savings rates and bookings of the current cycle.

## Layout

- Header card (FinTrack-own goal header card): icon tile, “Cycle n” (when repeating), `pn-progress-ring shape="half"` (with a `label`) with the percent in its centre, “€0.00” and the target under the ends of the arc (part of the card, not of the ring), below “Saved” and the amount, “Still missing”.
- Buttons “Deposit” (`filled`) and “Withdraw” (`tinted`) side by side, stacked when space is short.
- List: Due (date, “n days left”), Rhythm (“Restarts after the payout”), Account, when repeating “Previous cycles” (“Last paid out €520.00”, count).
- Section “Savings rates” (only when `share_rates` or admin) with “Add savings rate” (`tinted sm`, in the `pnAction` slot of `pn-section-header`): per rate the amount and rhythm, “Next: …”, “Until the goal”, “€495.00 booked in 11 deposits”; ended rates with the badge “Ended” (`pn-badge tone="neutral"`).
- Section “Transactions” with “Show all”: bookings of the current cycle.

## Actions

- Deposit/Withdraw → B04 with the goal pre-selected
- Add savings rate → B06, tap a rate → B07
- … → Edit (B02), Delete (`PnDialog.confirm()`; deletes rates, bookings and cycles; no Undo)
- Show all → S04, booking → S05

## Rules

- The row “Account” is missing for a member who cannot see the accounts (`accountId` is `null`).
- Saved = deposits − withdrawals of the current cycle (`cycleNo`, `savedCents` of the goal); reached, percent and “Still missing” come from `goalProgress()`.
- When a booking reaches the goal (event `goalReached` of a create or an edit): notification “Goal reached” and sheet B08.
- Repeat: a withdrawal that brings the balance from above 0 to exactly 0 ends the cycle, whether the target was reached or not (event `cycleRestarted`); the goal restarts with `cycle + 1`, the due date moves to the next date of the rhythm after both the old due date and the payout, the payout goes into `goal_cycle`. Changing the rhythm to “none” later keeps the previous cycles.
- A savings rate ending “When the goal is reached” ends automatically when it is reached.

## Implementation status

- Built in `features/goals/goal-page.ts`; `GoalActions` opens the sheets and says in a toast how an action ended. A goal of another household makes that household active first (online only); switching the household while the page is open leads to [S02](S02-savings-goals.md). Both come from `HouseholdRecordPage`, shared with [S07](S07-account-detail.md).
- The key data has the heading “Details”. “Doesn’t repeat” stays in one piece, also at 320 px in German (`ft-long-value-row`). “Account” opens S07; its name and bank wrap. “Previous cycles” shows the last payout and the number and opens a sheet with one row per cycle; it stays when the goal no longer repeats. “Cycle n” in the header card shows only while the goal repeats.
- “Deposit” and “Withdraw” stand below the header card and open the sheet of [B04](B04-withdraw-from-goal.md) with their type; only with `goals.write`. Both are disabled offline, “Withdraw” also while nothing is saved.
- After a booking the progress, the cycle and the last transactions change at once from the answer. The page is read again only when the goal was reached or no longer is, or a new cycle began (rates, previous cycles), when a reading was still under way, and when the sheet closes after a failed try. A booking for another goal changes nothing on the page.
- A rate that runs “Until the goal” is ended by the API at its next due date, not by the deposit that reaches the goal, so it is still active until then. Its row says “Ends because the goal is reached” instead of announcing a deposit that will not come. Undoing that deposit therefore leaves no ended rate behind.
- After the payout of the last cent “Withdraw” is disabled, so the focus goes to “Deposit”.
- Savings rates: “Add savings rate” opens [B06](B06-add-savings-rate.md) and an active rate [B07](B07-edit-savings-rate.md), both only with `rates.write`; ended rates and those of a member who may only view are plain rows. Without rates the section is there only for a member who may add one (“No savings rates yet”), and it is missing without the right to see them.
- A rate has two lines below its title, so dates are short and the German texts are too (“Bis Ziel”, “24-mal”, “495,00 € in 11 Einzahlungen”). At 320 px a rate whose last date is in another year, and below 390 px one whose next date is too, ends in “…”; the title with the largest amounts does as well. B07 shows everything.
- After adding, changing or ending a rate the list and the progress follow at once from the answer; the page is read again when the rate has booked a deposit.
- Transactions: the last five of the current cycle; each opens [S05](S05-transaction.md). “Show all” ([S04](S04-savings-goal-transactions.md)) is there once the goal has a transaction, also when only an earlier cycle has some. The page is read again when a deleted one comes back (“Undo”).
- “Back” and deleting the goal lead to S02 with the segment the goal was opened from.
- “More actions” is missing for a member who may only view. The question before deleting says that transactions, savings rates and previous cycles go with the goal and that this cannot be undone.
- The notification “Goal reached” ([S18](S18-notifications.md)) goes to the members who can see the goal, but not to the one whose booking reached it: they get B08. A deposit of a savings rate that the API books by itself is told to everybody.
- The header has the bell first and “More actions” after it; a member who may only view has the bell alone. Back on [S18](S18-notifications.md) leads here again, and from here to S02 with the segment it was left with.

## Data

- `GET /api/goals/:id`, `GET /api/goals/:id/cycles`, `GET /api/goals/:id/rates`, `GET /api/households/:hid/bookings?goalId=…&cycleNo=…&pageSize=5`
- `DELETE /api/goals/:id`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-section-header` (heading level 2–6; “Show all” with `showAll` / `(showAllClick)`, or “Add …” `tinted sm` in the `pnAction` slot), `pn-nav-bar mode="inline"`, `pn-progress-ring shape="half"` (with `label`), `button[pnButton]`, `pn-list` / `pn-list-row`, `pn-badge`, `pn-menu`, `PnDialog.confirm()`.

FinTrack-own: goal header card `ft-goal-header-card` (icon tile, cycle, `pn-progress-ring shape="half"` with the percent, zero and target below the ring ends, “Saved” and “Still missing” as a description list; “Still missing” never below zero).

## Open points / notes

- The header card is FinTrack-own (composed from `pn-card`, `pn-icon`, `pn-progress-ring`). Whether Pane plans a goal card could not be verified in the Pane repository.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Car insurance
- Button: Bell (count 3)
- Button: More actions
- Button: Deposit (filled)
- Button: Withdraw (tinted)
- Row: Due 32 days left 1 January 2027
- Row: Rhythm Restarts after the payout Yearly
- Row: Account Checking account · Sparkasse
- Row: Previous cycles Last €520.00 ausgezahlt 1
- Heading: Savings rates
- Button: Add savings rate (tinted)
- Row: €45.00 monthly Next: 28 December · Until the goal €495.00 booked in 11 deposits
- Heading: Transactions
- Button: Show all (plain)
- Row: Savings rate 2 days ago · monthly Deposit + €45.00
- Row: Savings rate 28 October · monthly Deposit + €45.00
- Row: Savings rate 28 September · monthly Deposit + €45.00
