# S02 · Savings goals

Source: screen catalogue → S02 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                   |
| ---------------- | --------------------------------- |
| Route (proposal) | `/goals`                          |
| Navigation       | Tab “Savings goals”. Large title. |

## Purpose

All savings goals of the household, split into active and reached.

## Layout

- Header: large title, household link in `[pnSubtitle]`, `pn-icon-group` with bell and “+” (create savings goal).
- `pn-segmented` “Active ({n})” / “Reached ({n})”.
- One card per goal: icon, name, due date (“15 December · 15 days left” or “No target date”), progress bar, “€250.00 of €400.00”, percent; below it the repeat (“Yearly”) and the savings rates (“€45.00 monthly” or “2 savings rates”) as subtitle text or `pn-badge tone="neutral"` – not `pn-chip`, which is a toggleable filter without counts.
- Desktop: cards in a grid (several columns).

## Actions

- “+” → B01
- Card → S03

## Rules

- Sorted by due date, goals without a date last, then by name without regard to case; the API answers in this order. A household has at most 100 savings goals (`409 GOAL_LIMIT_REACHED`).
- “Reached”: the current cycle is fully saved and (when repeating) not yet paid out.
- Without edit rights (shared household, `can_edit` false) there is no “+”. Nor for a member who can edit but cannot see the accounts (`share_balances` off): a goal needs an account.

## Data

- `GET /api/households/:hid/goals` (implemented; progress follows with the bookings, the rate summary with the savings rates)

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Empty: “No savings goals yet” with “Create savings goal” (Z09).

## Pane components

Pane 0.3.0: `pn-nav-bar mode="large"` (FinTrack switches it to the compact bar on scroll), `pn-icon-group`, `pn-segmented`, `pn-card`, `pn-progress-bar` (with `label`), `pn-badge tone="neutral"`, `pn-empty-state`.

FinTrack-own: goal card `ft-goal-card` (composition of `pn-card`, `pn-icon`, `pn-progress-bar`, `pn-badge tone="neutral"`; the name is a button in a heading whose hit area covers the card), household switcher.

## Open points / notes

- Card here, row on S01 – deliberately two densities (see feature backlog, “later”).

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Heading: Savings goals
- Button: Bell (count 3)
- Button: Create savings goal
- Segmented: Active (5) Reached (0)
