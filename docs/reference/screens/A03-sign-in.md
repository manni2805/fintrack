# A03 · Sign in

Source: screen catalogue → A03 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                            |
| ---------------- | -------------------------- |
| Route (proposal) | `/login`                   |
| Navigation       | Sub-page of A01 with Back. |

## Purpose

Sign in with e-mail and password – the only way to sign in ([ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md)), and the first step for accounts with two-factor sign-in ([ADR 0024](../../adr/0024-mfa-for-local-sign-in.md)); the name from sign-up is a display name, not a login.

## Layout

- Back, title “Sign in”, “Good to see you.” (“Schön, dass du da bist.”).
- Fields E-mail (icon `mail`), Password (`lock`), “Show password”. Every password, e-mail and name field of the sign-in pages, D02, B25, B26, B29, B30 and S15 has its icon (`lock`, `mail`, `user`).
- Primary action “Sign in” (`filled`); below it “Forgot password?” and “Create new account” (`plain`), all three `lg block` and stacked.

## Actions

- Sign in → last active household, home S01; `mfaRequired` → [A06](A06-enter-code.md); `mfaEnrolmentRequired` → [A07](A07-required-two-factor-setup.md); with an invitation that waits back to [A05](A05-accept-invitation.md)
- Forgot password? → A04
- Create new account → A02

## Rules

- “Create new account” only in registration mode `open`. In `invite` mode “New accounts here are by invitation only.” stands in its place, in `closed` mode “Sign-up is closed on this FinTrack.”, small, muted and centred (as on [A01](A01-welcome.md)).
- Wrong credentials: one message “Email or password is incorrect.” (do not reveal which field is wrong).
- An empty password or e-mail is not sent, because the API would count an empty password as a wrong one: “Fill in this field.” at the field, with the focus at the first one and announced at every try.
- Offline: “You are offline. You need an internet connection to sign in.”
- OIDC and passkeys are not part of v1.
- Too many attempts: field-independent message with the waiting time (`429`, progressive delay, no hard lock).
- Sign-in creates a new session (rotation) and clears the offline cache if a different user was signed in before.
- **Deactivated account** (`403 ACCOUNT_DEACTIVATED`, only after the right password): `pn-banner tone="warning"` above the fields “This user account is deactivated. Contact the administrator of this FinTrack.” The e-mail address stays, the password is emptied. A wrong password says nothing about it. The same banner stands there after [D02](D02-dialog-sign-in-again.md); the address never says it.
- A note above the fields says why the user is here again: the sign-in with a code expired, the second factor was set up elsewhere, this FinTrack now requires one (from [D02](D02-dialog-sign-in-again.md)), or the account was (probably) deleted ([B26](B26-delete-account.md)). It is shown once and kept in memory only. An expired sign-in is a `warning`, the others are `info`.
- When the sign-in with a second factor has ended with such a note, the e-mail address of that attempt is filled in again. It is kept in memory only, together with the pending sign-in: not in storage, not in the address. It is gone after the sign-in, after Back, after a reload and once it was shown.
- After sign-in the stored `user_preferences.language_code` wins over the device setting.

## Data

- `GET /api/auth/csrf` (pre-session CSRF token)
- `POST /api/auth/login`
- `GET /api/auth/me` on app start

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-text-field`, `pn-checkbox`, `button[pnButton]`, `pn-banner`.

## Implementation status (first slice, auth UI)

- Built in `features/auth/sign-in-page.ts`, route `/login`. Wrong credentials give one message in a banner, not at a field; `429` says how long to wait (`Retry-After`).
- After sign-in the CSRF token is fetched again and `GET /api/auth/me` loads the user, then the app opens the start page S01. If a tap on a Web Push notification led to the sign-in, S18 or S19 opens instead ([ADR 0031](../../adr/0031-web-push.md)).
- `mfaRequired` opens A06, `mfaEnrolmentRequired` A07 (`core/auth/sign-in-flow.ts`). When one of them leads back here, a banner says why.
- Deferred: passkeys.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Sign in
- Label: Email
- Field: input:email “name@example.com“
- Label: Password
- Field: input:password
- Label: Show password
- Field: input:checkbox
- Button: Sign in (filled)
- Button: Forgot password? (plain)
- Button: Create new account (plain)
