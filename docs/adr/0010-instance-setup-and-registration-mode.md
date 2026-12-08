# 0010 – Instance setup by the first visitor and a registration mode

- Status: accepted
- Date: 2026-12-08
- Deciders: the owner (setup without one-time code, registration modes); details by Claude Code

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
- `POST /api/setup` creates the first user with `is_instance_admin = true` and its private household, signs it in and records `instance_settings.setup_completed_at`. It runs in one transaction with a lock on `instance_settings`; a second request after a user exists answers 409 `SETUP_ALREADY_COMPLETED`. Afterwards the endpoint is closed for good.
- No one-time code. **Risk:** whoever reaches a fresh instance first becomes its admin. The self-hosting guide tells the self-hoster to finish the setup before the instance is reachable by others (for example before opening the reverse proxy or port forwarding). Listed in [arc42 §11](../architecture/11-risks.md).

**Registration mode**

- `instance_settings.registration_mode` is `open`, `invite` or `closed`, stored in the database. On the first start it is taken from `REGISTRATION_MODE` (default `invite`); later changes happen in the database (admin screens come later), the variable then has no effect.
- `open`: anyone can sign up (A02).
- `invite`: sign-up only with a valid invitation – an **app invitation** created by the instance admin, or a **household invitation** created by a household admin. The invitation link opens A05.
- `closed`: no new accounts; household invitations can only be accepted by existing users.
- `GET /api/config` reports the mode so A01 can hide "Create account".

### Consequences

- Good: zero-friction setup in a home lab; the default `invite` keeps an instance reachable from the internet closed to strangers.
- Bad: the setup race above; mitigated only by documentation (and by the default that a fresh instance is usually reachable only from the LAN).
- Bad: changing the mode needs an admin screen or SQL until the admin screens exist.

## More information

- Screens: [A00 Instance setup](../reference/screens/A00-instance-setup.md), [A05 Accept invitation](../reference/screens/A05-accept-invitation.md)
- Data model: [`instance_settings`, `app_invitation`](../reference/data-model.md#instance)
- API: [setup and registration](../reference/api.md#setup-registration-and-invitations)
