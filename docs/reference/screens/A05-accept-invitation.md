# A05 · Accept invitation

New page (2026-12-08), not in the prototype; closes the gap “invitation acceptance has no screen” of the review. Decisions: [ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md), [ADR 0012](../../adr/0012-passwords-and-sessions.md).

|                  |                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------- |
| Route (proposal) | `/invitation#token=…` (the token stays in the fragment and is sent to the API in the body)    |
| Navigation       | Target of an invitation link. No tab bar when signed out; sub-page with Close when signed in. |

## Purpose

Accept an invitation: a **household invitation** (join a shared household) or an **app invitation** (create an account in registration mode `invite`).

## Layout

- On load the app sends the token to the API and shows a preview card:
  - household invitation: “{inviter} invites you to the household “{household}”.” and the permission (“Can edit” or “View only”), valid until …;
  - app invitation: “You are invited to use this FinTrack.”, valid until ….
- Signed out, household invitation, sign-up allowed (`signupAllowed` in the preview): the sign-up form of A02 inline with the invitation (“Create account”) and “I already have an account” (`plain lg block`, A03).
- Signed out, household invitation, sign-up not allowed: text “Sign in to join. On this FinTrack you need an existing user account for that.” and only “Sign in” (`filled lg block`, A03); no sign-up.
- Signed out, app invitation: the sign-up form of A02 inline (Name, E-mail, Password), “Create account”.
- Signed out, app invitation, sign-up not allowed (mode `closed`): no card, only “No new accounts” with “Sign in”, as on [A02](A02-sign-up.md).
- Signed in, household invitation: “Join household” (`filled lg block`) and “Not now” (`plain lg block`).
- Invalid link: `pn-empty-state` “This invitation isn’t valid” – “It has expired, was already used or was withdrawn. Ask for a new one.” (unknown, expired, used, withdrawn or revoked look the same), with “Sign in”, or “Open FinTrack” when signed in.

## Actions

- Join household → the household becomes active, S01, toast “You joined {household}”.
- Create account → account (and, for a household invitation, the membership) → S01, on an instance that requires a second factor through [A07](A07-required-two-factor-setup.md).
- Sign in / I already have an account → A03, then [A06](A06-enter-code.md) or A07 if needed, then back to this page, now signed in.
- Not now → S01 (the invitation stays valid until it expires).

## Rules

- App invitations allow creating an account in every mode but `closed`.
- Household invitations allow creating an account in `open` mode, and in `invite` or `closed` mode only while the instance setting `household_invite_signup` is on (default off). Otherwise only an existing account can accept, and the page offers only “Sign in” ([ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md)).
- An e-mail invitation is bound to the invited address: only the account with exactly this e-mail can accept it (compared case-insensitively after normalisation). A signed-in user with another e-mail sees “This invitation is for a different e-mail address.” and “Sign out” (`plain lg block`). A link invitation is not bound.
- Tokens are single use, valid for 7 days, stored only as a hash; the page sets `Referrer-Policy: no-referrer` and removes the fragment from the address bar after reading it.
- The token survives the sign-in **in memory only**, never in storage or the address. It is dropped when the invitation was used or declined, when the user leaves the sign-in pages, and by a reload; then the link has to be opened again.
- Already a member: “You are already a member of {household}.” with “Open household”.
- Accepting is rate-limited and written to the audit log.
- Offline: banner “You are offline. You need an internet connection to accept the invitation.”

## Data

- `POST /api/invitations/preview` (`{ token }`)
- `POST /api/invitations/accept` (`{ token }`, signed in)
- `POST /api/auth/register` with `invitationToken` (signed out)

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-card`, `pn-text-field`, `pn-checkbox`, `button[pnButton]`, `pn-empty-state`, `pn-banner`, `PnToast.show()`.

FinTrack-own: password rules checklist.

## Implementation status (first slice, auth UI)

- Built in `features/auth/invitation-page.ts` for **app invitations** (registration mode `invite`): route `/invitation#token=…`, the token is removed from the address at once, `POST /api/invitations/preview` shows the card with the expiry date, then the A02 form with the token.
- `INVITATION_EMAIL_MISMATCH` is shown at the e-mail field; an invalid link shows an empty state; `signupAllowed: false` shows `ft-no-sign-up` with "Sign in". Signed in, the page shows a note and "Open FinTrack".

## Implementation status (households slice)

- Household invitations are built: the card names inviter, household, permission and expiry ("You are invited to the household …" when the inviting account was deleted). Signed in: "Join household" and "Not now"; joining clears the offline cache, reads the session and the households again (the server makes the household active), shows the toast and opens the start page.
- `409 ALREADY_MEMBER` shows "You are already a member of “…”." with "Open household": the answer carries no household id, so the household is found by name among the user's shared households and made active when the name is unique; otherwise S13 opens the active one.
- `403 INVITATION_EMAIL_MISMATCH` shows the error text with "Sign out" (`plain lg block`); afterwards the page shows the signed-out variant.
- Signing in comes back to the invitation (since 2026-12-14): `core/auth/pending-invitation.ts` holds the token in memory from “Sign in” until this page opens again, also through A06 and A07. Back on A03 returns here too.
