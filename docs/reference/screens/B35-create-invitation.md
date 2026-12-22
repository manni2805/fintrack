# B35 · Create invitation

Source: design 1.2.0 of the instance administration, 21 Dec 2026 (private, not part of the repository). Decisions: [ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md), [ADR 0012](../../adr/0012-passwords-and-sessions.md).

Sheet (declarative `pn-sheet`), opened from [S33](S33-sign-up.md) and [S31](S31-users.md); for somebody who comes from [B20](B20-invite-person.md) it opens by itself over S33. Primary action in `.pn-sheet-actions`, `lg block`. Closed by X, swipe or a tap outside.

## Purpose

Create a link with which one person can create a user account on this FinTrack.

## Content

- “Note (optional)”, at most 60 characters, placeholder “e.g. Lena”, hint “Only for you, so you recognise your invitations.”
- “Email (optional)”, hint “Then only this address can use the link.”
- “The person gets their own private household. You invite people to a shared household on the household page.”
- Primary action “Create link” (`filled`)

**Then the link**, title “Invitation link”: “Send the link to the person you want to invite. They create their own user account with it.”; the link in full (monospace, from the left), “Copy link” (`tinted block`, `copy`) → toast “Link copied”; “Valid for 7 days and one user account. FinTrack shows the link only now.”; primary action “Done”. The focus goes to “Copy link”.

## Rules

- **The link lives in the memory of this sheet only**, as in [B34](B34-account-action.md): it is forgotten when the sheet closes, also because the session has ended. If the sheet is closed before the link is there, it is not shown later. Closing without copying asks nothing.
- Empty fields are not sent. Errors stand at the field; everything else, also how long to wait after too many invitations (`429`), above the button, and the input stays. Each opening starts with empty fields.
- **Nothing is sent again by itself**, neither after [D02](D02-dialog-sign-in-again.md) nor after a lost answer. Then: “There may already be an invitation, but its link can’t be shown any more. Withdraw it and create a new one.” S33 reads its list again.
- S33 shows the new invitation as soon as it exists.
- Not offered in the mode “Closed”.
- The role is gone (`403`): “No access” replaces the page and the sheet.
- Offline: the primary action is disabled, with the usual line.

## Data

- `POST /api/admin/invitations` → `201 { id, link, expiresAt }` ([API](../api.md))

## Implementation status

- Built in `features/admin/create-invitation-sheet.ts` and `invitation-form.ts`; the finished link is `link-step.ts`, as in B34.

## Pane components

Pane 0.3.0: `pn-sheet`, `pn-text-field`, `pn-card`, `button[pnButton]`, `pn-banner`, `PnToast.show()`.
