# B33 · Show in households

Source: owner decision of 2026-12-18 ([ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md)); replaces the section “Shared with” of the S09 proposal. Not in the prototype.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Closed by X, swipe or a tap outside.

> **E2: approved on 2026-12-18, first version** ([ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md)). The one deliberate reference across households ([ADR 0011](../../adr/0011-household-permissions-and-isolation.md#exception-tax-exemption-shared-into-another-household)).

## Purpose

Choose the shared households in which the selected holder’s tax exemption can be seen, read-only.

## Content

- Text “Tax exemption of {holder}” (a person, or “{person} & {person}”).
- One `pn-list-row` per shared household the user is a member of, with a `pn-switch` (labelled by the household name) and the subtitle “Tax exemption switched on in the household” or “Tax exemption switched off in the household”.
- Hint “Members see the orders and the usage with your notes; they cannot change anything. A household shows it only while its “Tax exemption” switch is on.”
- Without a shared household: “You are not a member of a shared household yet.” and no switches.

## Action

None besides the switches: each switch saves at once, like S19. A failed save turns the switch back and shows `pn-banner tone="danger"` “Not saved”.

## Rules

- Opened from S09 “…” → “Show in households”, private household only.
- Only the managing user; only into shared households they are a member of. Leaving or being removed from a household deletes their shares into it.
- A switch that is on for a household whose `share_exemption` is off stays on; the data appears there once an admin switches it on.
- Offline: the switches are disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) below the list.

## Data

- `GET /api/exemption-holders/:id/shares`
- `PUT /api/exemption-holders/:id/shares/:hid`, `DELETE /api/exemption-holders/:id/shares/:hid`
- `GET /api/households` (the user’s shared households), `GET /api/households/:hid` for each of them (`shareExemption` is not in the list)

## Implementation status

- Built in `features/exemption/shares-sheet.ts`, opened by `ExemptionActions`; `ExemptionSharesService` (`core/exemption/`) reads and changes the shares.
- The changes of one household are sent one after the other. Quick on, off, on ends in the state the user sees last, and what is not needed any more is not sent.
- After a lost answer the shares are read again. If the user has switched again meanwhile, the newer state is sent in any case, so a share never stays that was switched off.
- A change that is on its way when the sheet is closed is finished; a failure then shows in a toast.
- A household that is gone (`404`) leaves the list, with “This household is no longer available to you.”; if the holder is gone, the sheet closes with a message.

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()`, `pn-list` / `pn-list-row`, `pn-switch`, `pn-banner`.
