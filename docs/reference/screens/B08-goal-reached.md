# B08 · Goal reached

Source: screen catalogue → B08 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Congratulations when a goal is reached; offer to pay out.

## Content

- Trophy icon, name, amount, text about the restart when repeating

## Action

Primary action: “Pay out now” (`filled lg block`).

- “Pay out later” (`plain`, `lg block`).

## Rules

- Shown after a create or an edit whose answer has the event `goalReached`, also when a savings rate books a deposit at once (B06, B07); not after a delete or an “Undo”.
- “Pay out now” opens B04 with type withdrawal and the full amount; for a repeating goal that payout completes the cycle.
- Offline: the sheet shows; “Pay out now” is disabled with the offline line.

## Implementation status

- Built in `features/bookings/goal-reached-sheet.ts`. `BookingSheet` opens it once its own sheet has left the screen, without a success toast. The amount is what is saved, which can be more than the target.
- “Pay out later”, X, swipe and a tap outside only close it; the goal stays reached.
- It also closes when the user leaves S03 or the session ends.

## Data

- –

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-icon`, `pn-amount`.

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled “Pay out now” points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Goal reached
- Button: Close
- Button: Pay out now (filled)
- Button: Pay out later (plain)
