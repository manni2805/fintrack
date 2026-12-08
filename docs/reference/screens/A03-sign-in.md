# A03 · Sign in

Source: screen catalogue → A03 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                            |
| ---------------- | -------------------------- |
| Route (proposal) | `/login`                   |
| Navigation       | Sub-page of A01 with Back. |

## Purpose

Sign in with e-mail and password – the only way to sign in ([ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md)); the name from sign-up is a display name, not a login.

## Layout

- Fields E-mail, Password, “Show password”.
- Primary action “Sign in”; below it “Forgot password?” and “Create new account” (`plain`).

## Actions

- Sign in → last active household, home S01
- Forgot password? → A04
- Create new account → A02

## Rules

- Wrong credentials: one message “Email or password is incorrect.” (do not reveal which field is wrong).
- Offline: “You are offline. You need an internet connection to sign in.”
- OIDC and passkeys are not part of v1.
- Too many attempts: field-independent message with the waiting time (`429`, progressive delay, no hard lock).
- Sign-in creates a new session (rotation) and clears the offline cache if a different user was signed in before.
- After sign-in the stored `user_preferences.language_code` wins over the device setting.

## Data

- `GET /api/auth/csrf` (pre-session CSRF token)
- `POST /api/auth/login`
- `GET /api/auth/me` on app start

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.1.0: `pn-text-field`, `pn-checkbox`, `button[pnButton]`, `pn-banner`.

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
