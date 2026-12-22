# A07 · Set up two-factor sign-in (required)

New page (2026-12-14), not in the prototype. Decision: [ADR 0024](../../adr/0024-mfa-for-local-sign-in.md).

|                  |                                                                                                                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Route (proposal) | `/login/two-factor`                                                                                                                                                              |
| Navigation       | After A00, A02, A03 or A05 when the answer is `mfaEnrolmentRequired` (`AUTH_LOCAL_MFA=required`). Sub-page of A03 with Back. Opened any other way, or reloaded, it leads to A03. |

## Purpose

An instance that requires a second factor: an account without one sets it up before it gets in.

## Layout

- Title “Two-factor sign-in” (“Zwei-Faktor-Anmeldung”, which fits at 320 px), text “This FinTrack requires a second factor. Set it up now to finish signing in.”
- The steps of [B29](B29-set-up-two-factor-sign-in.md) without the password, which was entered a moment ago: authenticator app (below 840 px the key first and the QR code on demand, from 840 px the QR code first), then recovery codes. The same components (`features/mfa/`).

## Actions

- Confirm code → the recovery codes
- I have saved the codes → S01; right after the instance setup [A08](A08-you-are-the-administrator.md); with an invitation that waits ([A05](A05-accept-invitation.md)) back to it
- Back → A03, only in the first step; the sign-in that was started is dropped here

## Rules

- The account gets in only after the first right code; the answer carries the recovery codes and completes the sign-in. The page keeps showing the codes until “I have saved the codes”. There is no Back in this step; leaving another way (browser Back, reload, closing the tab) asks first. Leaving while the first code is being checked waits for the answer, because the codes exist only there.
- The sign-in waits for 10 minutes. Afterwards (`401 MFA_SIGN_IN_EXPIRED`) A03 opens and says so. The next sign-in leads here again with a new key.
- `409 MFA_ALREADY_ENABLED` (set up elsewhere meanwhile): A03 opens with “The second factor is already set up. Sign in again with a code.”
- A key that was not confirmed in time (`409 MFA_ENROLMENT_EXPIRED`): the text of the error and “Start again”, which asks for a new key.
- Offline: the offline line above the primary action, which is disabled.

## Data

- `POST /api/auth/mfa/enrolment` → `{ secret, otpauthUri }` (when the page opens)
- `POST /api/auth/mfa/enrolment/confirm` (`{ code }`) → `{ status, recoveryCodes }`, then a new CSRF token and `GET /api/auth/me`

Endpoints and fields: [API](../api.md).

## States

Loading (a skeleton in the place of key and QR code), offline and error as in `states.md`.

## Pane components

As [B29](B29-set-up-two-factor-sign-in.md), on a page instead of a sheet.

## Implementation status (two-factor sign-in, 2026-12-14)

- Built in `features/auth/required-mfa-page.ts` with the steps in `features/mfa/`. `mayLeaveGuard` asks before the codes are lost, `beforeunload` covers reloading and closing the tab.
