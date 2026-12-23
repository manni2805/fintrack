# S13 · Household

Source: screen catalogue → S13 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Route (proposal) | `/household`                                                                                                                        |
| Navigation       | Desktop: sidebar “Manage → Household”, the start of the navigation there: large title, no Back. Phone: More → Household (sub-page). |

## Purpose

Manage the active household: members, invitations, sharing.

## Layout

- `pn-card` with the household name, “Private · only for you” or the member count, button “Switch household”.
- Section “Members”: avatar, name, role (“Manager” / “Member”; DB `admin` / `member`), “Can edit” or “View only”.
- Section “Invitations” (shared, admins only): open invitations with the derived status (`pn-badge`). Leaving ends the invitations the user sent.
- Section “Sharing”: savings goals, savings rates, balances, exemption as `pn-switch` (each with a `label`, admins only); in the private household an explanatory text. A switch that is off hides the area from non-admins. The exemption switch only allows what members shared into the household themselves (from S09); when it is off, shared exemption data is hidden from everyone, admins included.
- Section “General”: row “Time zone” with the place and its distance from UTC, for example “Berlin, UTC+1”. Every member sees it; for members who are not admins and offline the row is disabled, and the footer says who can change it.

## Actions

- Switch household → B17
- … → Rename (B19), Create household (B18); in shared households also Invite person (B20), Hand over admin (make another member Manager, then optionally step down), Leave or dissolve household (`PnDialog.confirm()`)
- Member → B22, invitation → B21
- Time zone → [B39](B39-time-zone.md) (admins)

## Rules

- Permissions: [ADR 0011](../../adr/0011-household-permissions-and-isolation.md). Admins can do everything; members with `can_edit` manage goals, rates, bookings and balances of shared areas; accounts are changed only by their owner or an admin.
- The last admin must hand over before leaving and cannot be demoted.
- When the last member leaves or deletes their account, the household is deleted.
- If the session expires while the user leaves or dissolves a household, the request is not sent again after [D02](D02-dialog-sign-in-again.md): the others may have left meanwhile, so leaving can always delete the household. A toast says “You’re signed in again. You’re still a member of “Wir zwei”.”, or, when dissolving or leaving as the last or perhaps the last member, “You’re signed in again. “Wir zwei” still exists.” The user starts again ([ADR 0005](../../adr/0005-re-login-during-input.md)).
- Accounts of a member who leaves stay in the household without an owner; returning does not bring the ownership back. Dissolving deletes the accounts.
- Private household: no invitations, no sharing, cannot be deleted.

## Data

- `GET /api/households/:hid`, `GET /api/households/:hid/members`, `GET /api/households/:hid/invitations` (admins)
- `PATCH /api/households/:hid` (name, time zone, sharing)
- `POST /api/households/:hid/leave`, `DELETE /api/households/:hid`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## Implementation status

- API implemented (households API, part 1): household with switches, members (e-mail addresses only for admins), rename and switches, dissolve, leave, change and remove members, link invitations with renew and revoke. Invitations by e-mail wait for mail.
- Built in `features/household/household-page.ts` (`/household`), reached from More → Household on the phone and the sidebar group "Manage" on desktop. The page reads the active household, its members and – for admins of a shared household – its invitations, and loads again when the active household changes. A `404` (household gone, user removed) shows a toast, reads the households again and opens the start page.
- Members are `pn-list-row icon="user"` rows, not avatars: Pane 0.3.0 fills the icon tile of `pn-list-row` only with a square avatar, which is for logos; a round avatar for people in a list row is still a Pane candidate. Rows open B22 only for admins (`members.update`); for everyone else they are plain rows.
- Invitations lists pending and expired invitations from the newest 100 (the API has no status filter; with more than 100 accepted or revoked invitations older open ones would not show). Invitations that ended more than 30 days ago are deleted and no longer listed. Each row opens B21.
- "Sharing": admins of a shared household get the four `pn-switch` rows; they apply at once (`PATCH`), flip back with a toast offline or on failure. Members who are not admins see no Sharing section at all; the private household keeps its explanation.
- The header has the bell first and "More actions" after it, below 840 px in the compact bar and from there beside the large title. Back on [S18](S18-notifications.md) leads here again.
- "More actions" (`pn-menu` from a `more` icon button in the nav bar, via `ft-page-header`'s `pnTrailing` slot) lists only what the shared policy allows: Rename household (B19), Invite person (B20), Create household (B18), Leave household, Dissolve household. Leaving reads the members again before it asks, so the last member learns that the household is deleted; if that read fails, the question names the deletion as possible. Leave and dissolve ask with `PnDialog.confirm()` (destructive), clear the offline cache, read the session again and open the start page; `409 LAST_ADMIN` shows its text in a toast. The question before leaving says that the user’s accounts stay in the household without an owner and that the others no longer see a tax exemption the user shares there; to the last member it says instead that the household and all its data are deleted for good.
- "Hand over admin" has no menu item of its own: an admin makes another member Manager in B22 and then steps down with "Make member" on their own row (confirmed).
- Switching from the card opens B17 (`ft-household-switch-sheet`), which reads `GET /api/households` for the member counts when it opens.

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-section-header` (heading level 2–6; “Show all” with `showAll` / `(showAllClick)`, or “Add …” `tinted sm` in the `pnAction` slot), `pn-nav-bar`, `pn-card`, `pn-avatar`, `pn-list` / `pn-list-row`, `pn-switch` (with `label`, in `[pnTrailing]`), `pn-badge`, `pn-menu`, `PnDialog.confirm()`.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Household
- Button: Bell (count 3)
- Button: More actions
- Heading: Private
- Button: Switch household (tinted)
- Heading: Members
- Row: DU Demo User (you) Manager
- Heading: Sharing
