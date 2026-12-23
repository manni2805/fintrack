# S15 · Profile

Source: screen catalogue → S15 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Route (proposal) | `/profile`                                                                                                                     |
| Navigation       | Phone: More → Profile. Desktop: profile at the bottom of the sidebar, the start of the navigation there: large title, no Back. |

## Purpose

Change your own details, security, sign out.

## Layout

- Avatar with “Choose photo”.
- Fields Name, Username (3–20 characters, a–z, 0–9, dot, underscore; whether to keep it in v1 is open), E-mail; “Save changes” is enabled only once something has changed. Changing the e-mail asks for the current password.
- Section “Security”: Change password; “Two-factor sign-in” with “On” or “Off” (icon `shield`; 2 or fewer recovery codes left: a `pn-badge` `warning` in the row, “Only {n} codes left” or “No codes left”); “Active sessions” (device, which wraps instead of being cut, last used, “Sign out” per session and “Sign out everywhere else”). Biometric sign-in is not part of v1.
- “Sign out” as `button[pnButton] variant="destructive"` (Pane has no red list row); last “Delete user account”, the same kind of button, with the line “Deletes your user account and your private household for good.” below it.

## Actions

- Change password → B25
- Two-factor sign-in → [B29](B29-set-up-two-factor-sign-in.md) while off, [B30](B30-two-factor-sign-in.md) while on
- Sign out → D01
- Delete user account → B26

## Rules

- Signing out clears this user’s offline cache ([ADR 0014](../../adr/0014-offline-read-only.md)).
- A changed name that is not saved asks before it is lost, on every way out inside the app: Back, tab bar, sidebar, bell, the Back of the browser. Title “Discard changes?”, text “Your new name isn’t saved yet.”, “Keep editing” (first, has the focus) / “Discard” (`destructive`); German “Änderungen verwerfen?”, “Dein neuer Name ist noch nicht gespeichert.”, “Weiter bearbeiten” / “Verwerfen”. Escape keeps the page, and a tap outside does nothing (Pane Dialog).
- After “Keep editing” the page, the input and the address are as before. The focus goes back to the control that was used, or to the name if the focus was nowhere.
- No question if the name is the saved one (unchanged, changed back, saved) or differs only in spaces around it, which are not saved anyway. A name that was emptied asks.
- While the name is being saved, leaving waits for the answer, at most 2 seconds: once it is saved the page is left without a question, and if saving failed it asks. After the 2 seconds it asks as well, and the question goes and the page is left if the name is saved after all.
- Offline the question is the same: the name is not saved, and staying keeps it until there is a connection.
- One question at most. While recovery codes are shown (B29, B30) only the question about the codes comes, and “Close anyway” gives up the name too. None after “Sign out” in D01 (again if signing out fails), none after the user account was deleted, none when the session is over or somebody else has signed in. While [D02](D02-dialog-sign-in-again.md) is open the page stays, because D02 is about the same input: “Discard input” leaves. A question that is open when the session ends goes with the page.
- Reloading or closing the tab does not ask.
- Two-factor sign-in offline: the row stays readable and both sheets open, changes are disabled there.

## Data

- `PATCH /api/me`
- `GET /api/me/mfa` ([ADR 0024](../../adr/0024-mfa-for-local-sign-in.md))
- `GET /api/me/sessions`, `DELETE /api/me/sessions/:publicId` (sessions are identified by a random public id, never the internal one), `DELETE /api/me/sessions`
- `POST /api/auth/logout`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-nav-bar mode="inline"`, `pn-avatar`, `pn-text-field`, `button[pnButton]` (`variant="destructive"` for “Sign out”), `pn-dialog`, `pn-list` / `pn-list-row`, `pn-badge`.

## Implementation status (first slice, auth UI)

- Built in `features/profile/profile-page.ts` (`/profile`): Name with "Save changes" (enabled once changed), e-mail read-only, "Security" with B25, active sessions (current first as "This device", "Sign out" per other session, "Sign out everywhere else"), "Sign out" → D01.
- “Two-factor sign-in” (since 2026-12-14): `features/profile/security-section.ts` reads `GET /api/me/mfa` and holds B29 and B30. After a change the state and the sessions are read again; the state also when the row is opened. If it was turned on or off in another tab, the sheet closes and a toast gives the reason. `mayLeaveGuard` asks when the page is left while recovery codes are shown. The state is not kept for offline yet, as nothing else of the API is.
- The bell stands alone in the `pn-icon-group` of the header. Back on [S18](S18-notifications.md) leads here again. It leaves the page like every other way out, so a changed name asks first.
- The question about the name (owner decision of 2026-12-23) is `discard-name-dialog.ts`, asked by `mayLeave()` of the page through `mayLeaveGuard`. It is a `pn-dialog` of the page and not `PnDialog.confirm()` as D01, because only the user can close that one: it would stay over the sign-in page when the session ends (Pane candidate: a way to close `PnDialog.confirm()` from the app). “Discard” puts the saved name back, so a page that leads on to another one does not make the profile ask twice.
- The device name ("Firefox on Windows") is read from the stored `User-Agent` (`device.ts`).
- Offline (read-only, ADR 0014) a warning banner says so; "Save changes", the session "Sign out" buttons and "Sign out everywhere else" are disabled. "Sign out" (D01) still ends the session on this device.
- “Delete user account” (since 2026-12-15) opens [B26](B26-delete-account.md), also offline, where it can only be read. It asks for a code if “Two-factor sign-in” is on.
- Deferred: avatar and photo, username, e-mail change, passkeys.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Profile
- Button: Bell (count 3)
- Button: Choose photo (tinted)
- Label: Name
- Field: input:text
- Label: Username
- Field: input:text
- Label: Email
- Field: input:email
- Button: Save changes [disabled] (filled)
- Row: Windows Hello Sign in with fingerprint, face or PIN
- Row: Change password
- Row: Sign out
- Row: Delete account
