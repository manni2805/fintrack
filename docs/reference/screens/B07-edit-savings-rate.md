# B07 · Edit savings rate

Source: screen catalogue → B07 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Edit or end a savings rate.

## Content

- as B06, pre-filled; hint “11 deposits booked so far. All dates follow from the first deposit.”

## Action

Primary action: “Save changes” (`filled lg block`).

- Second action “End savings rate” (`variant="destructive"`, `lg block`; Pane has no red button).

## Rules

- “End savings rate” (with `PnDialog.confirm()`) sets status `ended`; booked deposits remain.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- The form of [B06](B06-add-savings-rate.md), opened by a row on S03 with `rates.write`. Ended rates and the rates of a member who may only view do not open.
- “Save changes” is disabled until something is changed, and only changed fields are sent: a first deposit in the past can stay, another one has to be today or later. After a lost answer the fields of that try are sent again, also when they were set back.
- A number of deposits below what is booked is refused at its field (“11 deposits have already been booked.”), before it is sent or with the number the API answers.
- If saving ends the rate at once – as many deposits as are booked, a last day that has passed, a last deposit of today – a `pn-banner tone="warning"` right above the button says so; it stays in view while the sheet scrolls.
- “End savings rate” asks: “Nothing more is booked. Deposits booked so far stay. You can’t start this savings rate again.” Other changes in the form are dropped. A failure gives the focus back to the button.
- A rate that has ended elsewhere meanwhile (`409 RATE_ENDED`) is said above the button; the page is read again when the sheet closes. If the rate is gone, the sheet closes with a toast.
- After the end the row is no button any more, so the focus goes to “Add savings rate”.
- The API does not answer the date of the last deposit. The preview takes it from the next date, which differs only when the dates of the rate were changed after its last deposit.

## Data

- `PATCH /api/rates/:id` and `POST /api/rates/:id/end` → `{ rate, goals, events }`

## Pane components

as B06, plus `button[pnButton] variant="destructive"` and `PnDialog.confirm()`.

## Elements in the prototype (English UI)

- Heading: Edit savings rate
- Button: Close
- Label: Amount per deposit
- Field: input:text “0,00“
- Label: Rhythm
- Field: select:select-one
- Label: First deposit
- Field: input:date
- Label: End
- Label: Never
- Field: input:radio
- Label: When the goal is reached
- Field: input:radio
- Label: On a date
- Field: input:radio
- Label: After a number of deposits
- Field: input:radio
- Button: Save changes (filled)
- Button: End savings rate (destructive)
