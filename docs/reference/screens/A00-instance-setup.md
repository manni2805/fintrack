# A00 · Instance setup

New page (2026-12-08), not in the prototype. Decision: [ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md).

|                  |                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Route (proposal) | `/setup`                                                                                                                       |
| Navigation       | Only while no user exists: every route redirects here. No tab bar, no sidebar, no Back. Afterwards the route redirects to A01. |

## Purpose

Create the instance admin of a fresh FinTrack: the first account, with its private household.

## Layout

- App icon and the name “FinTrack”, title “Set up FinTrack”.
- Text: “You are the first person here. The account you create now manages this FinTrack: it can create reset links and invite people.”
- `pn-banner tone="warning"`: “Finish the setup before other people can reach this address. Whoever completes it first becomes the administrator.”
- Fields Name, E-mail, Password (rules as on A02), “Show password”.
- Primary action “Create administrator account” (`filled`, `lg block`).
- Footer: language switch as on A01.

## Actions

- Create administrator account → signed in, once [A08](A08-you-are-the-administrator.md), then S01 (empty state) with the one-time install offer (B28). With `AUTH_LOCAL_MFA=required` (answer `mfaEnrolmentRequired`) → [A07](A07-required-two-factor-setup.md) first.

## Rules

- Available only while no user exists (`GET /api/config` → `setupRequired: true`). If someone else finished the setup in the meantime, the API answers `409 SETUP_ALREADY_COMPLETED`; the page shows “This FinTrack is already set up.” and leads to A03.
- No one-time code (owner decision). The risk and the advice to finish the setup first are in the self-hosting guide and [arc42 §11](../../architecture/11-risks.md).
- Password: 12 to 128 characters, not a common password, no composition rules ([ADR 0012](../../adr/0012-passwords-and-sessions.md)).
- The account becomes the one administrator (`instance_settings.admin_user_id`, [ADR 0030](../../adr/0030-instance-administration.md)) and gets a private household and its person (E2); the language chosen on this page is saved to `user_preferences.language_code`.
- The registration mode starts with the value of `REGISTRATION_MODE` (default `invite`); the page shows it as a short note (“New accounts: only with an invitation.”). The administrator can change it right afterwards on [A08](A08-you-are-the-administrator.md), and later on [S33](S33-sign-up.md).
- Offline: banner “You are offline. You need an internet connection to set up FinTrack.”; the button is disabled.

## Data

- `GET /api/config`
- `GET /api/auth/csrf` (pre-session CSRF token)
- `POST /api/setup`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-text-field`, `pn-checkbox`, `button[pnButton]`, `pn-banner`.

FinTrack-own: password rules checklist (`ft-password-rules`, see [A02](A02-sign-up.md)). Language switch: the globe button `ft-language-switch` as on [A01](A01-welcome.md) (owner decision of 2026-12-08).

## Implementation status (first slice, auth UI)

- Built in `features/auth/setup-page.ts` with the shared account form `ft-account-form`. Route `/setup`, reachable only while `setupRequired`; every other route leads here until then.
- The active language (the device language, or the one switched on this page) is sent as the admin's account language. `409 SETUP_ALREADY_COMPLETED` shows a note with "Sign in" → A03. Offline the primary action is disabled and a warning banner explains why.
- The answer can be `mfaEnrolmentRequired` (`AUTH_LOCAL_MFA=required`): A07 opens first, then A08.
- Deferred: the common-password rule cannot be checked while typing (the list lives in the API; open question). The large-to-compact nav bar on scroll is not built.
