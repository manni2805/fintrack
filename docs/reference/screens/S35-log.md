# S35 · Log

Source: design 1.2.0 of the instance administration, 21 Dec 2026 (private, not part of the repository). Decision: [ADR 0030](../../adr/0030-instance-administration.md#the-log).

|            |                                                                           |
| ---------- | ------------------------------------------------------------------------- |
| Route      | `/admin/log`                                                              |
| Navigation | [S30](S30-administration.md) → “Log”; sub-page with Back, on desktop too. |

## Purpose

Follow who signed in, what failed, and what was changed about user accounts and access.

## Layout

- Two `pn-select`: “Event” (All, Sign-ins, Failed attempts, New accounts, Administration) and “Person” (All, then everybody by name). Side by side from two times 160 px on, otherwise below each other.
- One list per day, newest first: “Today”, “Yesterday”, “2 days ago”, then the date. Each row: icon, event, the person below it, the time on the right (“09:22”, in German without “Uhr”).
- None: `pn-empty-state` (`history`) “No entries” – “No entries match these filters.”
- “Show more” (`tinted lg block`) below the entries while there are older ones; 30 at a time.
- At the end: “Entries are deleted after 180 days. The log never contains financial data.”

| Event                                | Action                                      | Icon                   |
| ------------------------------------ | ------------------------------------------- | ---------------------- |
| Sign-in                              | `auth.signIn.succeeded`                     | `log-in`               |
| Sign-in failed                       | `auth.signIn.failed`                        | `alert`, `warning`     |
| Wrong code                           | `auth.mfa.failed`                           | `alert`, `warning`     |
| User account created                 | `auth.signUp`, `setup.completed`            | `user-plus`            |
| User account deleted                 | `auth.account.deleted`                      | `trash`                |
| User account deactivated / activated | `admin.user.deactivated`, `…activated`      | `lock`, `check-circle` |
| Password link created                | `auth.password.resetLinkCreated`            | `key`                  |
| Second factor reset                  | `auth.mfa.reset`                            | `shield`               |
| Signed out everywhere                | `auth.session.ended`                        | `logout`               |
| Sign-up changed                      | `admin.registration.updated`                | `user-plus`            |
| Invitation created / withdrawn       | `invitation.app.created`, `…revoked`        | `mail`, `close`        |
| Administrator changed                | `admin.role.transferred`                    | `arrow-left-right`     |
| Test mail sent                       | `admin.mail.tested`                         | `mail`                 |
| the identifier itself                | an action of a newer API that the app lacks | `history`              |

## Actions

- Row → [B37](B37-log-entry.md)
- A filter applies at once and starts again with the newest entries.
- Show more → the next 30 below the others; the first new entry gets the focus.

## Rules

- Only for the administrator; for everybody else “No access”, as on S30.
- **The person** is the account the event is about.
  - The account no longer exists: “Deleted user account”. Its name is kept nowhere.
  - A failed sign-in with an address that has no account: “Unknown user account”. The address that was typed is not stored.
  - The event is about no account (sign-up, invitations, test mail): who did it. That can also be “Command line”.
- A failed attempt has its icon on the `warning` colour, and the words say it as well.
- Event and person wrap, also in the middle of a very long word; nothing of them is cut.
- **Filters:** both combine. “Person” finds what somebody did and what is about them. Two people with the same name have their address behind it.
  - They are neither in the address nor stored, and they are gone with the page.
  - The entries stay until the new ones are here (after a second a skeleton takes their place); a polite live region says how many there are now. An answer to an older filter is dropped. If the new entries do not come, the old ones go: they are not what was asked for.
  - If the list of people cannot be read, “Person” has only “All”, and the log works. If the chosen person has been deleted, it goes back to “All”.
- **More entries:** there are no page numbers and no total, because the API goes on from the last entry (cursor). An entry is never there twice.
- If the next entries do not come, the others stay. The error with “Retry” stands in place of “Show more” and gets the focus.
- When FinTrack is back after an interruption, as many entries as were shown are read again, so nobody loses their place.
- Offline as on S30; the filters and “Show more” are disabled.

## Data

- `GET /api/admin/users` for the filter “Person”
- `GET /api/admin/audit-events?group=&userId=&cursor=` ([API](../api.md)). Which actions are listed, the API decides ([ADR 0030](../../adr/0030-instance-administration.md#the-log)).

## Implementation status

- Built in `features/admin/log-page.ts`; `features/admin/log-reader.ts` reads the pages. It is not the `PagedList` of S08, which has numbered pages, a total and a place in the address.
- What an action is called and who the person is is in `features/admin/log-events.ts`. `byDay()` (`core/format/by-day.ts`) makes the days, as on [S18](S18-notifications.md).

## States

Loading, error, no access and offline as in [`states.md`](states.md).

## Pane components

Pane 0.3.0: `pn-nav-bar mode="inline"`, `pn-icon-group`, `pn-list` / `pn-list-row` (`iconColor="warning"`), `pn-select`, `pn-skeleton`, `button[pnButton]`, `pn-empty-state`, `pn-sheet` (B37).
