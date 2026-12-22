# S02 · Savings goals

Source: screen catalogue → S02 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                           |
| ---------------- | --------------------------------------------------------- |
| Route (proposal) | `/goals`                                                  |
| Navigation       | Tab “Goals”, in the sidebar “Savings goals”. Large title. |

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

## Implementation status

- Built in `features/goals/goals-page.ts`. `GoalsService` (`core/goals/`) holds the goals of the active household; the page reads them when it opens or the household changes. Creating, editing and deleting change the list without reading it again, in the order of the API.
- A member who cannot see the goals has no tab “Goals”, and the page shows “Not found” with a way back, as on [S06](S06-accounts.md).
- “+” and “Create savings goal” in the empty state exist only with the rights to write goals and to see the accounts ([ADR 0011](../../adr/0011-household-permissions-and-isolation.md)). If the household has no account yet, they explain that a goal needs one and offer “Add account” ([B09](B09-add-account.md)); once it is saved, B01 opens with this account, unless the household was switched meanwhile.
- A long name wraps on the card and is hyphenated by the browser.
- An empty segment says “No active savings goals” or “No savings goal reached yet”; without any goal the segments are missing. The page opens with the active goals, also after switching the household. The segment is part of the address (`/goals?show=reached`, nothing for the active goals), so a reload and “Back” from S03 return to it; changing it adds no step to the history.
- On desktop the grid has two columns inside the content column (640 px).
- The bell (`ft-notification-bell` in `features/notifications/`) is the first icon of the header’s `pn-icon-group`; every button of the group is `variant="plain"`, as Pane’s IconGroup asks. Its badge is the unread count (“9+” from ten), its name says it (“Notifications, 3 unread”), and it opens [S18](S18-notifications.md), whose Back returns here with the focus on the bell.

## Data

- `GET /api/households/:hid/goals` (with the saved amount and, with the right to see them, the active savings rates)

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
