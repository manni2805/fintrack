# S13 · Household

Source: screen catalogue → S13 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                            |
| ---------------- | -------------------------------------------------------------------------- |
| Route (proposal) | `/household`                                                               |
| Navigation       | Desktop: sidebar “Manage → Household”. Phone: More → Household (sub-page). |

## Purpose

Manage the active household: members, invitations, sharing.

## Layout

- `pn-card` with the household name, “Private · only for you” or the member count, button “Switch household”.
- Section “Members”: avatar, name, role (“Manager” / “Member”; DB `admin` / `member`), “Can edit” or “View only”.
- Section “Invitations” (shared, admins only): open invitations with the derived status (`pn-badge`).
- Section “Sharing”: savings goals, savings rates, balances, exemption as `pn-switch` (each with a `label`, admins only); in the private household an explanatory text. A switch that is off hides the area from non-admins. The exemption switch only allows what members shared into the household themselves (from S09); when it is off, shared exemption data is hidden from everyone, admins included.

## Actions

- Switch household → B17
- … → Rename (B19), Create household (B18); in shared households also Invite person (B20), Hand over admin (make another member Manager, then optionally step down), Leave or dissolve household (`PnDialog.confirm()`)
- Member → B22, invitation → B21

## Rules

- Permissions: [ADR 0011](../../adr/0011-household-permissions-and-isolation.md). Admins can do everything; members with `can_edit` manage goals, rates, bookings and balances of shared areas; accounts are changed only by their owner or an admin.
- The last admin must hand over before leaving and cannot be demoted.
- When the last member leaves or deletes their account, the household is deleted.
- Private household: no invitations, no sharing, cannot be deleted.

## Data

- `GET /api/households/:hid`, `GET /api/households/:hid/members`, `GET /api/households/:hid/invitations` (admins)
- `PATCH /api/households/:hid` (name, sharing)
- `POST /api/households/:hid/leave`, `DELETE /api/households/:hid`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## Implementation status

- API implemented (households API, part 1): household with switches, members (e-mail addresses only for admins), rename and switches, dissolve, leave, change and remove members, link invitations with renew and revoke. Invitations by e-mail wait for mail.
- The screen itself is not built yet.

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.2.1: `pn-nav-bar`, `pn-card`, `pn-avatar`, `pn-list` / `pn-list-row`, `pn-switch` (with `label`, in `[pnTrailing]`), `pn-badge`, `pn-menu`, `PnDialog.confirm()`.

FinTrack-own: section header (title + “Show all” `plain` or “Add …” `tinted sm`; Pane candidate `pn-section-header`, FinTrack-own until then).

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
