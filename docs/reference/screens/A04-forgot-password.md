# A04 · Forgot password

Source: screen catalogue → A04 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------- |
| Route (proposal) | `/forgot-password`, then `/reset-password#token=…` (token in the fragment, never in the path) |
| Navigation       | Sub-page of A03 with Back.                                                                    |

## Purpose

Request a link to reset the password.

## Layout

- Field E-mail, primary action “Send link”.
- Then a confirmation page “Link sent”; the link leads to “New password” (or “Link expired”).

## Actions

- Send link → confirmation
- Link from the e-mail → new password → “Password changed” → A03

## Rules

- The confirmation always appears, even if the e-mail is unknown (same response and timing).
- Without SMTP (`mailEnabled: false`): no form; the page explains “Ask the administrator of this FinTrack for a reset link.” The instance admin creates a one-time link in the app or with a CLI command ([ADR 0001](../../adr/0001-optional-smtp-mail.md)).
- The link is valid for 30 minutes (links created by the admin or the CLI: 24 hours), single use; a new request invalidates older requested links, but not a link from the admin or the CLI; using any link invalidates the others. The reset page sends `Referrer-Policy: no-referrer`.
- After the reset all sessions of the user end; “Password changed” → A03.
- New password: same rules as A02.

## Data

- `POST /api/auth/password/forgot`
- `POST /api/auth/password/reset`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.2.1: `pn-text-field`, `button[pnButton]`, `pn-empty-state` (confirmation, “Link expired”, no-SMTP hint).

## Implementation status (first slice, auth UI)

- Built in `features/auth/forgot-password-page.ts` (`/forgot-password`): without mail it says to ask the instance admin for a reset link. With mail (since the mail slice, 2026-12-12) a form with the e-mail address and “Send link”, then “Check your inbox” with the same text for every address; field errors at the field, `429` and other failures in a banner, the form is kept.
- The reset link page `/reset-password#token=…` is `features/auth/reset-password-page.ts`: the token is read from the fragment and removed from the address with `history.replaceState`. Unknown, used and expired links all show "Link expired" – with mail it offers “Request new link”, without mail it asks for a new link from the admin. Success shows "Password changed" with "Sign in".

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Reset password
- Label: Email
- Field: input:email “name@example.com“
- Button: Send link (filled)
