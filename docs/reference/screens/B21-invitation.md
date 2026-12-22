# B21 · Invitation

Source: screen catalogue → B21 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

View an open invitation.

## Content

- E-mail (or “Invitation by link”) and status badge (`pn-badge`)
- Invited by, Sent, Valid until, Permission

## Action

Primary action: “Send again” (`filled lg block`).

- “Revoke” (`variant="destructive"`, `lg block`).

## Rules

- “Send again” creates a new token, mails it and resets validity to 7 days; for an invitation by link the button is called “Renew link”, creates a new link and shows it once with “Copy link” (the old one becomes invalid).
- Whoever sends it again takes the invitation over: “invited by” then names that manager.
- An e-mail invitation stays bound to its address after “Send again”; a link invitation stays unbound.
- “Revoke” makes the link invalid at once. An invitation also ends when the manager who sent it leaves, is removed, becomes a member or deletes the account.
- The status line for a link invitation says “Link not retrievable – renew to copy it again”, because only the hash is stored.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status (households slice)

- Built in `features/household/invitation-sheet.ts`, opened from an invitation row on S13.
- A link invitation's primary action is "Renew link" and shows the new link once (`ft-invitation-link`); an e-mail invitation's is "Send again" and closes with a toast. "Revoke" asks with `PnDialog.confirm()` (destructive).
- Below the renewed link stands the sentence of [B20](B20-invite-person.md) about the account, if the invitation does not let a person without one sign up.
- `409 INVITATION_INVALID` (accepted or revoked meanwhile) shows its text above the buttons; a `404` closes the sheet with a toast and S13 reads its invitations again.

## Data

- `POST /api/households/:hid/invitations/:id/renew`
- `DELETE /api/households/:hid/invitations/:id`

## API status

With SMTP (since 2026-12-12) renewing an e-mail invitation (“Send again”) mails a new link to the bound address and answers with `link: null`; if the mail cannot be sent, the old link works again and the request answers `503 MAIL_DELIVERY_FAILED`. Without SMTP an e-mail invitation cannot be renewed (`400`, `email: MAIL_DISABLED`); it can still be revoked.

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-list` / `pn-list-row`, `pn-badge`, `button[pnButton] variant="destructive"`.

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Open points / notes

- “Open link (simulation)” only in the prototype.

## Elements in the prototype (English UI)

- Heading: Invitation
- Button: Close
- Row: Invited by Demo User
- Row: Sent 2 days ago, 08:46
- Row: Valid until 5 December
- Row: Right View only
- Button: Send again (filled)
- Button: Open link (simulation) (tinted)
- Button: Withdraw (destructive)
