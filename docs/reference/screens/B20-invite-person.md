# B20 · Invite person

Source: screen catalogue → B20 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Invite a person to a shared household.

## Content

- Text “To The two of us”. Invitations are valid for 7 days.”
- Only while an invitation does not let a person without an account sign up (`signupAllowed: false`): a quiet sentence that the person needs a user account and, without one, has to be invited to FinTrack first
- Type: By e-mail / By link (`pn-segmented` in a `pn-field-group`); “By e-mail” only when mail is configured (`mailEnabled`). Hint below: “By e-mail: only this address can accept.” / “By link: anyone with the link can accept it once.”
- E-mail address (for e-mail)
- `pn-switch` “Can edit” (otherwise “View only”; goals, rates, bookings and balances of shared areas, [ADR 0011](../../adr/0011-household-permissions-and-isolation.md))

## Action

Primary action: “Send invitation” (`filled lg block`).

## Rules

- Two kinds ([ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md)): **by e-mail**, bound to that address (only an account with exactly this e-mail can accept, compared case-insensitively after normalisation); **by link**, not bound (anyone with the link can accept).
- Both are single use, valid for 7 days, renewable (the old link becomes invalid) and revocable; status pending, accepted, expired, revoked (derived from timestamps).
- Whether the invitee may create a new account depends on the registration mode and `household_invite_signup` (see [A05](A05-accept-invitation.md)).
- If it may not, the sheet says so before the invitation is made, for both ways, as a `t-footnote` in the muted colour and not as a warning. The administrator of the instance also gets the button “Create invitation” (`plain lg block`): it closes this sheet and opens [S33](S33-sign-up.md) with [B35](B35-create-invitation.md); the address says nothing about it. In `closed` mode the sentence says that new accounts cannot be created, because an invitation to FinTrack would not help either.
- By link (always available, the only way without SMTP): after creation the link is shown **once** with “Copy link”; only its hash is stored ([ADR 0001](../../adr/0001-optional-smtp-mail.md), [ADR 0012](../../adr/0012-passwords-and-sessions.md)).
- Admins only; never into a private household; rate-limited.
- The link opens [A05](A05-accept-invitation.md) (`/invitation#token=…`).
- The invitation e-mail uses the inviter’s language (the invitee has no account yet).
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status (households slice)

- Built in `features/household/invite-sheet.ts`, opened from "More actions" on S13 (admins of a shared household).
- Without mail (`mailEnabled: false`) the type selector is not shown, the hint for links is, and the primary action reads "Create link". "By email" defaults when mail is configured; the primary action reads "Send invitation" then.
- The created link is shown once in a read-only field with "Copy link" (`filled`) and "Done" (`plain`) – `ft-invitation-link`, shared with B21. If the clipboard is not available, a toast says to copy it from the field.
- The sentence about the account (`accountHint`) stands below “To …” and again below the finished link, which replaces the form; the button of the administrator does not stand there, because leaving would lose the link. `signupAllowed` comes with the invitations that S13 reads; if it is missing or could not be read, there is no sentence and inviting works as always.
- When the finished link replaces the form, its field takes the focus (`ft-invitation-link`, also after “Renew link” in B21).
- Until mail exists the API answers an e-mail invitation with the field error `MAIL_DISABLED`, shown at the e-mail field ("This FinTrack can't send email. Ask the administrator.", the text the mail work uses too). `403` shows the household permission text above the buttons.
- An e-mail invitation is never shown as a link: the sheet treats `link` as nullable (`null` for e-mail invitations once they are mailed) and closes with "Invitation sent". `503` (the e-mail could not be sent, nothing was changed) shows "The invitation couldn't be sent …" above the buttons and keeps the input; `429` shows the waiting time. B21 "Send again" behaves the same.

## Data

- `POST /api/households/:hid/invitations`
- `signupAllowed` of `GET /api/households/:hid/invitations`, read by [S13](S13-household.md)

## API status

With SMTP (since 2026-12-12) `POST /api/households/:hid/invitations` with `email` binds the invitation to the address and mails the link in the inviter’s language; the response has `link: null`, so the sheet shows no “Copy link” for it. A failed delivery answers `503 MAIL_DELIVERY_FAILED` and nothing is created; at most 5 invitation mails per hour reach one address.

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-segmented` in `pn-field-group`, `pn-text-field`, `pn-switch`, `PnToast.show()` (“Link copied”).

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Invite person
- Button: Close
- Label: Type of invitation
- Segmented: By email By link
- Label: Email address
- Field: input:email “name@example.com“
- Row: Can edit savings goals View only
- Button: Send invitation (filled)
