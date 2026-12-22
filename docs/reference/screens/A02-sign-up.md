# A02 · Sign up

Source: screen catalogue → A02 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                            |
| ---------------- | -------------------------- |
| Route (proposal) | `/register`                |
| Navigation       | Sub-page of A01 with Back. |

## Purpose

Create an account; the private household is created automatically.

## Layout

- Sentence “With email and password. Your private household is created automatically.”
- Fields Name (display name, not a login), E-mail, Password with the rules as a checklist (12 to 128 characters, not a common password), “Show password”. No composition rules ([ADR 0012](../../adr/0012-passwords-and-sessions.md)).
- Primary action “Create account”, below it “I already have an account” (`plain`).

## Actions

- Create account → home S01; afterwards a one-time install offer (B28). Biometric sign-in is not part of v1. On an instance that requires a second factor (answer `mfaEnrolmentRequired`) → [A07](A07-required-two-factor-setup.md) first.
- I already have an account → A03

## Rules

- In the modes `invite` and `closed` this address shows `pn-empty-state` (`lock`) “No new accounts” – “You can’t create a user account on this FinTrack.” with “Sign in” (`filled lg block`, A03) instead of the form.
- Errors appear at the field (Pane: “form errors appear at the field”).
- Available in registration mode `open`; in `invite` mode with an app invitation from [A05](A05-accept-invitation.md); in `invite` or `closed` mode with a household invitation from A05 only while `household_invite_signup` is on ([ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md)). For an e-mail invitation the e-mail must be exactly the invited address.
- E-mail is unique; on a match: “There is already an account for this e-mail.” with a link to A03 (rate-limited; whether to use a generic response when SMTP is on is an open question).
- Password 12 to 128 characters, any characters, paste allowed, checked against a list of common passwords; no composition rules (same as B25 and A00).
- After creation: private household “Private” with the user as admin, and the user’s person for the tax exemption (E2).
- The language chosen before sign-up is saved to `user_preferences.language_code`.

## Data

- `GET /api/auth/csrf` (pre-session CSRF token)
- `POST /api/auth/register` → sets the session cookie

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-text-field`, `pn-checkbox` (“Show password”), `button[pnButton]`, `pn-empty-state`.

FinTrack-own: password rules checklist `ft-password-rules` (a list; a met rule shows the `check` icon, an open rule the `minus` icon, and each rule says “(met)” or “(not met)” to screen readers). It is meant to be linked from the password field with `aria-describedby`; `pn-text-field` cannot add an extra described-by id yet (Pane candidate), so the link is still open.

## Implementation status (first slice, auth UI)

- Built in `features/auth/sign-up-page.ts` with `ft-account-form`; route `/register`, the form only in registration mode `open`, otherwise `ft-no-sign-up` (shared with A05).
- `EMAIL_TAKEN` is shown at the e-mail field, field errors at their fields, everything else (e.g. `REGISTRATION_CLOSED`, `429` with the waiting time) in a `pn-banner` above the button.
- The answer can be `mfaEnrolmentRequired` (`AUTH_LOCAL_MFA=required`): A07 opens instead of the start page.
- Deferred: username (open in v1), the common-password rule while typing.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Create account
- Label: Name
- Field: input:text “First and last name“
- Label: Email
- Field: input:email “name@example.com“
- Label: Password
- Field: input:password
- Label: Show password
- Field: input:checkbox
- Button: Create account (filled)
- Button: I already have an account (plain)
