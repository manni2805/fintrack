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
- Section “Savings rates” (only when `share_rates` or admin) with “Add savings rate” (`tinted sm`, in the FinTrack-own section header): per rate the amount and rhythm, “Next: …”, “Until the goal”, “€495.00 booked in 11 deposits”; ended rates with the badge “Ended” (`pn-badge tone="neutral"`).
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

## Data

- `GET /api/goals/:id`, `GET /api/goals/:id/cycles`, `GET /api/goals/:id/rates` (later), `GET /api/households/:hid/bookings?goalId=…&cycleNo=…&pageSize=5`
- `DELETE /api/goals/:id`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.2.1: `pn-nav-bar mode="inline"`, `pn-progress-ring shape="half"` (with `label`), `button[pnButton]`, `pn-list` / `pn-list-row`, `pn-badge`, `pn-menu`, `PnDialog.confirm()`.

FinTrack-own: goal header card `ft-goal-header-card` (icon tile, cycle, `pn-progress-ring shape="half"` with the percent, zero and target below the ring ends, “Saved” and “Still missing” as a description list; “Still missing” never below zero), section header `ft-section-header` (heading level 2–6, title + “Show all” `plain sm` with the screen-reader label “Show all {what}” (German “Alle anzeigen: {what}”) or “Add …” `tinted sm`; Pane candidate `pn-section-header`, FinTrack-own until then).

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
