# B09 · Add account

Source: screen catalogue → B09 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Add an account (also used for editing, with “Save changes”).

## Content

- Text “You enter the balance yourself and change it whenever you like.”
- Name
- Account type (checking account, savings account, depot, cash, other; `pn-select`)
- Bank (optional; `pn-select` of the bank catalogue with the household’s own logos or initials, own bank possible)
- Current balance (“Leave empty for €0.00.”) with the checkbox “Overdrawn”

## Action

Primary action: “Add account” (`filled lg block`).

## Rules

- Name of at most 60 characters, unique within the household without regard to case (`ACCOUNT_NAME_TAKEN` at the field).
- A bank of the list or an own bank, not both.
- The device creates the id when the sheet opens, so “Add account” can be sent again after a lost answer without a second account. `409 ID_CONFLICT` usually means that the account was stored and has been changed since.
- The current balance belongs to adding only; when editing, the balance is changed with B10.
- Creating needs admin or `can_edit` with shared balances; the creator becomes the owner. Editing the account itself (“Save changes”) only for the owner or an admin.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- Built in `features/accounts/account-sheet.ts` for adding and editing. “Save changes” is disabled until something differs; only changed fields are sent, a changed bank always as `bankKey` and `bankName` with one of them `null`.
- The bank select offers “No bank”, the catalogue and “Other bank”, which shows the field “Name of the bank”. `pn-select` is the native select of the device and shows names only, without logos or initials (Pane candidate).
- The current balance can be negative with “Overdrawn”, as in B10.
- `CLIENT_ID_OUT_OF_WINDOW` (the clock of the device is wrong) shows its text above the button; the next try takes a new id. `ID_CONFLICT` shows its text and reads the list again.
- After a failed submit the focus goes to the first field with an error, otherwise back to the button ([error focus](_foundations.md)).
- A failed save has no “Retry” in the banner: the primary action directly below it does the same, as in the household sheets.

## Data

- `POST /api/households/:hid/accounts`
- `PATCH /api/accounts/:id`

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-text-field`, `pn-select`.

FinTrack-own: amount field (`pn-text-field` with `inputmode="decimal"` and “€” as `prefix` in English or `suffix` in German, parsed to cents by `parseAmountToCents()`, live hint in `hint`, `pn-checkbox` “Overdrawn”). The bank logo is `pn-avatar shape="square"` (see [foundations](_foundations.md)).

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Add account
- Button: Close
- Label: Name
- Field: input:text “e.g. checking account, piggy bank“
- Label: Account type
- Field: select:select-one
- Label: Bank (optional)
- Field: select:select-one
- Label: Current balance
- Field: input:text “0,00“
- Button: Add account (filled)
