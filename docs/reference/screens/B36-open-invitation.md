# B36 · Open invitation

Source: design 1.2.0 of the instance administration, 21 Dec 2026 (private, not part of the repository). Decisions: [ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md), [ADR 0012](../../adr/0012-passwords-and-sessions.md).

Sheet (declarative `pn-sheet`), opened from [S33](S33-sign-up.md). Closed by X, swipe or a tap outside.

## Purpose

See what an invitation to FinTrack is for, and withdraw it.

## Content

- “Note” (or “No note”), “Email” only if the invitation is bound to an address, “Created” with day and time (“Yesterday, 09:21”), “Valid until”.
- Footer: “FinTrack can’t show the link again. If it got lost, withdraw the invitation and create a new one.”

## Action

“Withdraw invitation” (`destructive lg block`) → dialog “Withdraw invitation?” – “The link stops working.” with “Withdraw” and “Cancel” → the sheet closes, toast “Invitation withdrawn”, S33 reads its list again and its title has the focus.

## Rules

- The word is “withdraw” (“zurückziehen”) here; household invitations are revoked (“widerrufen”, [B21](B21-invitation.md)).
- **The invitation is gone** (`404`: used, expired or withdrawn meanwhile): the sheet closes, toast “This invitation no longer exists.”, S33 reads its list again.
- **Lost answer:** the list is read. If the invitation is not in it any more, it counts as gone; otherwise “Not saved” stands above the button. Nothing is sent again by itself, also not after [D02](D02-dialog-sign-in-again.md).
- **Closed while the request runs:** the result still counts, and a toast says it, also a failure (“Not saved: …”). The sheet of another invitation that is open by then stays as it is; the list is read again if the invitation is gone.
- A value that does not fit next to its label stands below it, and breaks only if it is longer than the row, also a very long note or address.
- The role is gone (`403`): “No access” replaces the page and the sheet.
- Offline: the action is disabled, with the usual line.

## Data

- `DELETE /api/admin/invitations/:invitationId` → `204` ([API](../api.md))

## Implementation status

- Built in `features/admin/open-invitation-sheet.ts`. “Not saved” has no “Retry” of its own, as in the other sheets: the button right below it does the same.

## Pane components

Pane 0.3.0: `pn-sheet`, `pn-list` / `pn-list-row`, `button[pnButton]`, `pn-banner`, `PnDialog.confirm()`, `PnToast.show()`.
