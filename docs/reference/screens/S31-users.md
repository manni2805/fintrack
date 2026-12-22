# S31 · Users

Source: design 1.2.0 of the instance administration, 21 Dec 2026 (private, not part of the repository). Decision: [ADR 0030](../../adr/0030-instance-administration.md).

|            |                                                                             |
| ---------- | --------------------------------------------------------------------------- |
| Route      | `/admin/users`                                                              |
| Navigation | [S30](S30-administration.md) → “Users”; sub-page with Back, on desktop too. |

## Purpose

Find a user account of this instance and see its state at a glance.

## Layout

- Search field, placeholder “Name or email”, accessible name “Search users”.
- One list. Each row: initials, name, and on lines of their own
  - the e-mail address,
  - “Signed in {when}” (“Signed in today, 06:57”) or “Never signed in”; with a second factor also “· 2FA on”, which stays in one piece,
  - the badges “Administrator” (`accent`) and “Deactivated” (`warning`), if one applies.
- No result: `pn-empty-state` (`users`) “Nobody found” – “No user account matches your search.”

## Actions

- Row → [S32](S32-user.md)
- “+” in the header, “Invite person” → [B35](B35-create-invitation.md) over this page; not in the registration mode “Closed”

## Rules

- Only for the administrator; for everybody else “No access”, as on S30.
- Order: active accounts first, then deactivated ones, each by name as the language of the reader sorts (`Intl.Collator`), then by address.
- The search covers name and e-mail address, without regard to case. It runs in the browser over the list that is already there: what is typed is never in the address, never in a log and nowhere stored, and it is gone with the page.
- While there is a text in the field, a polite live region says how many were found (“2 users found”).
- The name wraps, also in the middle of a very long word. The address keeps to one line and ends in “…”; S32 shows it in full. The last sign-in wraps, so that “2FA on” never disappears; the design cuts both lines. For the same reason the German text is only „Zuletzt {when}“.
- “Signed in” is the last completed sign-in, after the second factor.
- Offline as on S30. A page that is already open stays, and the search still works.
- An empty list cannot occur: the administrator is always in it.

## Data

- `GET /api/admin/users` ([API](../api.md)) – not paged.

## Implementation status

- Built in `features/admin/users-page.ts`; order and search are in `features/admin/user-list.ts`.

## States

Loading, error, no access and offline as in [`states.md`](states.md).

## Pane components

Pane 0.3.0: `pn-nav-bar mode="inline"`, `pn-icon-group`, `button[pnIconButton]` with `pn-tooltip`, `pn-search-field`, `pn-list` / `pn-list-row`, `pn-avatar size="sm"` (decorative, in `[pnIcon]`), `pn-badge`, `pn-empty-state`.

Pane candidate: a row for a person. The icon tile of `pn-list-row` is a rounded square of 30 px with a ground of its own, so FinTrack makes it transparent and the round avatar fills it; and the subtitle is cut after two lines, so the third line needs an exception (as on [S18](S18-notifications.md)).
