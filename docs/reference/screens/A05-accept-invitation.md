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
- Signed out, household invitation, sign-up allowed (`signupAllowed` in the preview): “Create account” (`filled lg block`, A02 with the invitation) and “I already have an account” (`plain lg block`, A03, then back here).
- Signed out, household invitation, sign-up not allowed: text “Sign in to accept this invitation. You need an existing account.” and only “Sign in” (`filled lg block`, A03, then back here); no sign-up.
- Signed out, app invitation: the sign-up form of A02 inline (Name, E-mail, Password), “Create account”.
- Signed in, household invitation: “Join household” (`filled lg block`) and “Not now” (`plain lg block`).
- Invalid link: `pn-empty-state` “This invitation is no longer valid” – “Ask for a new invitation.” (unknown, expired, used or revoked look the same).

## Actions

- Join household → the household becomes active, S01, toast “You joined {household}”.
- Create account → account (and, for a household invitation, the membership) → S01.
- Not now → S01 (the invitation stays valid until it expires).

## Rules

- App invitations (mode `invite` only) always allow creating an account.
- Household invitations allow creating an account in `open` mode, and in `invite` or `closed` mode only while the instance setting `household_invite_signup` is on (default off). Otherwise only an existing account can accept, and the page offers only “Sign in” ([ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md)).
- An e-mail invitation is bound to the invited address: only the account with exactly this e-mail can accept it (compared case-insensitively after normalisation). A signed-in user with another e-mail sees “This invitation is for a different e-mail address.” and “Sign out” (`plain lg block`). A link invitation is not bound.
- Tokens are single use, valid for 7 days, stored only as a hash; the page sets `Referrer-Policy: no-referrer` and removes the fragment from the address bar after reading it.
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

Pane 0.2.1: `pn-card`, `pn-text-field`, `pn-checkbox`, `button[pnButton]`, `pn-empty-state`, `pn-banner`, `PnToast.show()`.

FinTrack-own: password rules checklist.

## Implementation status (first slice, auth UI)

- Built in `features/auth/invitation-page.ts` for **app invitations** (registration mode `invite`): route `/invitation#token=…`, the token is removed from the address at once, `POST /api/invitations/preview` shows the card with the expiry date, then the A02 form with the token.
- `INVITATION_EMAIL_MISMATCH` is shown at the e-mail field; an invalid link shows an empty state; `signupAllowed: false` shows a note and "Sign in". Signed in, the page shows a note and "Open FinTrack".
- Deferred to the households slice: household invitations (join, "Not now", sign in and come back to the link). The API for them exists (households API, part 1): the preview returns `household` with name, inviter and permission, `POST /api/invitations/accept` joins a signed-in user, and sign-up accepts a household invitation token.
