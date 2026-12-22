# S30 · Administration

Source: design 1.2.0 of the instance administration, 21 Dec 2026 (private, not part of the repository). Decision: [ADR 0030](../../adr/0030-instance-administration.md).

|            |                                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Route      | `/admin`                                                                                                                                                      |
| Navigation | Phone: “More” → “Manage” → “Administration”. From 840 px: “Administration” in the group “Manage” of the sidebar. Both only for the administrator (`sliders`). |

## Purpose

The start for the one person who runs this FinTrack.

## Layout

- While the administrator has no second factor: `pn-banner tone="warning"` “Secure your user account” – “As the administrator you should turn on two-factor sign-in.” with “Set up”.
- “Users” (`users`), without a number: this page does not read the list.
- “Sign-up” (`user-plus`) with the mode below it: “Open”, “Invite only” or “Closed”.
- “Log” (`history`), subtitle “Sign-ins and changes”.
- Group “Version”: “FinTrack {version}” (`info`, leads nowhere).
- Group “Role”: “Transfer administrator role” (`arrow-left-right`). Footer: “There is exactly one administrator. You see user accounts and access, but no financial data of other people.”

## Actions

- Users → [S31](S31-users.md)
- Sign-up → [S33](S33-sign-up.md)
- Log → [S35](S35-log.md)
- Transfer administrator role → [B38](B38-transfer-administrator.md) over this page
- Set up → [B29](B29-set-up-two-factor-sign-in.md) over this page; afterwards the banner is gone and the title has the focus. Leaving the page while the recovery codes are not saved asks first.

## Rules

- `user.isInstanceAdmin` of `GET /api/auth/me` decides. Everybody else who opens the address sees “No access” ([states](states.md#errors)), and no request is sent.
- The role can go to somebody else while the page is open. As soon as the app knows, the content gives way to “No access”, the entries disappear from the menu and the title has the focus.
- Nothing is kept on the device. Opened offline: “Not available offline” – “Administration is only available online.” with “Back”. A page that is already open stays, with the offline line above it.

## Data

- `GET /api/me/mfa` for the banner, `GET /api/config` (read at the start of the app) for the mode; the version is that of the app.

## Implementation status

- Built in `features/admin/admin-page.ts`. `AdminRead` and `ft-admin-state` (`features/admin/`) hold the states that all pages of the administration share, `AdminService` (`core/admin/`) sends the requests.
- Follows with later pull requests, each with its entry: the number of open invitations, status and configuration, and the note about a new version. There are no placeholders for them.

## States

Loading, error, no access and offline as in [`states.md`](states.md).

## Pane components

Pane 0.3.0: `pn-nav-bar`, `pn-icon-group`, `pn-list` / `pn-list-row`, `pn-banner`, `pn-empty-state`, `pn-sheet` (B29, B38).
