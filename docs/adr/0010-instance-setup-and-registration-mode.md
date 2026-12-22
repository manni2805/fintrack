# 0010 – Instance setup by the first visitor and a registration mode

- Status: accepted, amended by [ADR 0030](0030-instance-administration.md) (exactly one administrator)
- Date: 2026-12-08
- Deciders: the owner (setup without one-time code, registration modes, sign-in, household invitations and `household_invite_signup` on 2026-12-08); details by Claude Code

## Context and problem statement

A fresh FinTrack instance has no users. Someone must become the instance admin (needed for reset links without mail, [ADR 0001](0001-optional-smtp-mail.md)), and afterwards the self-hoster must control who can create an account. How is the first admin created, and who may sign up later?

## Considered options

For the setup:

1. The first visitor creates the instance admin (no secret)
2. A one-time setup code printed in the `api` log or created by a CLI command
3. The admin is created only by a CLI command

For sign-up: always open; open / invite / closed as a setting.

## Decision outcome

Chosen options: "the first visitor creates the instance admin" (the owner's choice) and "a registration mode".

**Setup**

- While no user exists, every page of the web app redirects to the setup page (A00); `GET /api/config` reports `setupRequired: true`.
- `POST /api/setup` creates the first user and its private household, signs it in and records `instance_settings.setup_completed_at` and `admin_user_id` (until 2026-12-22 the mark `is_instance_admin` on the user). It runs in one transaction with a lock on `instance_settings`; a second request after a user exists answers 409 `SETUP_ALREADY_COMPLETED`. Afterwards the endpoint is closed for good. The app then says once what the role means and lets the administrator choose the registration mode ([A08](../reference/screens/A08-you-are-the-administrator.md)).
- No one-time code. **Risk:** whoever reaches a fresh instance first becomes its admin. The self-hosting guide tells the self-hoster to finish the setup before the instance is reachable by others (for example before opening the reverse proxy or port forwarding). Listed in [arc42 §11](../architecture/11-risks.md).

**Registration mode**

- `instance_settings.registration_mode` is `open`, `invite` or `closed`, stored in the database. On the first start it is taken from `REGISTRATION_MODE` (default `invite`); afterwards the administrator changes it (`PATCH /api/admin/registration`), the variable then has no effect.
- `open`: anyone can sign up (A02).
- `invite`: sign-up only with an **app invitation** created by the instance admin, or with a household invitation while `household_invite_signup` is on (below). The invitation link opens A05.
- `closed`: no sign-up, except with a household invitation while `household_invite_signup` is on.
- `GET /api/config` reports the mode so A01 can hide "Create account". A01 and A03 say what the mode means, but not that `household_invite_signup` may be on.

**Sign-in**

- Sign-in is by e-mail and password only (A03). The name entered on sign-up is a display name, not a login.

**Household invitations**

- Two kinds (B20): **by e-mail**, bound to that address – only the account with exactly this e-mail can accept it (compared case-insensitively after normalisation: trimmed, Unicode NFC, `citext`); and **by link**, not bound – anyone with the link can accept it.
- Both are single use, valid 7 days, renewable (a new token; the old link becomes invalid) and revocable. The token is stored only as a hash and carried in the URL fragment ([ADR 0012](0012-passwords-and-sessions.md)).

**New accounts through household invitations**

- `instance_settings.household_invite_signup` (boolean) is taken on the first start from `HOUSEHOLD_INVITE_SIGNUP` (`true` / `false`, default `false`), stored in the database like the registration mode and later switched by the administrator in the same way; the variable then has no effect.
- It matters only in `invite` and `closed` mode (in `open` mode anyone can sign up anyway):
  - `false`: a household invitation can only be accepted by an existing account. A05 asks a signed-out visitor to sign in and offers no sign-up.
  - `true`: the invitation also allows creating a new account during acceptance; the account joins the household right away.
- **Security consequence:** with `true`, every household member can effectively bring new users onto the instance, outside the instance admin's control: household admins invite, and any user can create a shared household and becomes its admin. A link invitation also works for whoever the link is passed on to. Self-hosters who keep the instance to known people leave it `false`; a new account is audited (`audit_event` with the invitation as target).

### Implementation (authentication API, part 2, 2026-12-10)

- `POST /api/auth/register` implements `open` and `invite` with app invitations; household invitations have a seam in the sign-up (`SignUpGrant`) and arrive with the households API. In `closed` mode an app invitation does not allow sign-up either (the rule above names only household invitations as the exception); `POST /api/invitations/preview` then reports `signupAllowed: false`. Before the setup no sign-up is possible in any mode (`403 REGISTRATION_CLOSED`, checked again under the lock of `instance_settings` that the setup takes), so the first account is always the instance admin created on A00.
- App invitations are created with the CLI ([in the app since 2026-12-22](#addition-app-invitations-of-the-administrator-2026-12-22)): `docker compose exec api node dist/cli.js invite [--email <address>]`. The CLI warns when the mode is not `invite`.
- An address bound to an app invitation is compared like the sign-in address (trimmed, NFC, `citext`); a mismatch answers `403 INVITATION_EMAIL_MISMATCH` and leaves the invitation usable. The address is never returned by the preview nor written to the audit log.
- No CLI command to make further instance admins: neither this ADR nor `CLAUDE.md` asks for one (the data model mentions it); it stays open until admin screens are planned. Answered on 2026-12-22: there is exactly one administrator, and `make-admin <email>` moves the role in an emergency ([ADR 0030](0030-instance-administration.md)).

### Implementation (households API, part 1, 2026-12-10)

- `POST /api/auth/register` resolves a household invitation from the same `invitationToken` after app invitations: allowed in `open` mode, and in `invite` and `closed` mode while `household_invite_signup` is on; otherwise `403 REGISTRATION_CLOSED` and the invitation stays usable. In `closed` mode without the flag the request is refused before any token is looked at, as before. The new account joins the household in the sign-up transaction (membership as `member` with the invited `can_edit`, active household, invitation used once).
- `POST /api/invitations/preview` reports `kind: household` with the household's name, the inviter's name and the permission, and `signupAllowed` per the table above; `POST /api/invitations/accept` lets a signed-in user join.
- Household invitations by e-mail need SMTP: without it they are refused (`400`, field error `email: MAIL_DISABLED`); links work without mail. With SMTP (2026-12-12) the invitation is bound to the address and its link is only mailed ([ADR 0001](0001-optional-smtp-mail.md#implementation-notes-2026-12-12-mail-slice)).

### Addition: telling the inviting manager (2026-12-22)

- With the defaults a household invitation does not let a person without an account sign up, and the manager who invites them learned it only when the person was stuck. `GET /api/households/:hid/invitations` therefore carries `signupAllowed`: whether somebody without an account may create one with a household invitation. The sign-up, the preview and this field ask the same function (`householdInviteAllowsSignup`), so they cannot differ.
- Only this yes/no is given, not the two settings, and only to household admins. It stays out of the public `GET /api/config`: there a signed-out visitor sees the registration mode but not `household_invite_signup`, and would learn that a household link is a way in. For household admins it is nothing new, because they can preview a link of their own.
- The web app shows a hint in B20 and next to a finished link when the value is `false`. A missing value shows no hint and never blocks the invitation; the server decides at the sign-up.

### Addition: app invitations of the administrator (2026-12-22)

- `POST /api/admin/invitations` creates the same kind of invitation as the CLI: 7 days, single use, optionally bound to an address, the link only in the answer. It works in every mode. The administrator can add a **note** to recognise it, which nobody else ever sees.
- `GET /api/admin/invitations` lists the open ones, those of the CLI too, without a link: only its hash is stored.
- `DELETE /api/admin/invitations/:invitationId` withdraws an open one, in every mode. Withdrawing and signing up are conditional updates of the same row, so at the same moment exactly one of them succeeds. If the sign-up wins, the administrator gets `404`.
- An address that has an account already is not reported at the creation. The sign-up says so to the person.
- Screens: [S33](../reference/screens/S33-sign-up.md) (settings and open invitations), [B35](../reference/screens/B35-create-invitation.md) and [B36](../reference/screens/B36-open-invitation.md).

### Addition: changing the settings (2026-12-22)

- `GET` and `PATCH /api/admin/registration` read and change the mode and `household_invite_signup`, for the administrator only and without a password ([ADR 0030](0030-instance-administration.md)). `REGISTRATION_MODE` and `HOUSEHOLD_INVITE_SIGNUP` count only at the first start.
- Changing the mode ends no invitation. In `closed` an app invitation gives no account; if it is still valid when the mode changes back, it works again.
- Every change is recorded with the old and the new value (`admin.registration.updated`).
- The checks of a sign-up come before the password is hashed, which takes a while. Its transaction therefore reads the mode and the switch again, under the lock of `instance_settings` it takes anyway. A sign-up that was let in does not finish after the way was closed (`403 REGISTRATION_CLOSED`), and its invitation stays usable.

### Consequences

- Good: zero-friction setup in a home lab; the default `invite` keeps an instance reachable from the internet closed to strangers.
- Bad: the setup race above; mitigated only by documentation (and by the default that a fresh instance is usually reachable only from the LAN).
- Bad: the variables look as if they could be changed later. The configuration guide says that they cannot.
- Bad: an invitation link that is not bound to an e-mail works for whoever gets it; it is single use and expires after 7 days.

## More information

- Screens: [A00 Instance setup](../reference/screens/A00-instance-setup.md), [A05 Accept invitation](../reference/screens/A05-accept-invitation.md)
- Data model: [`instance_settings`, `app_invitation`](../reference/data-model.md#instance)
- API: [setup and registration](../reference/api.md#setup-registration-and-invitations)
