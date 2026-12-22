# S33 · Sign-up

Source: design 1.2.0 of the instance administration, 21 Dec 2026 (private, not part of the repository). Decisions: [ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md), [ADR 0030](../../adr/0030-instance-administration.md).

|            |                                                                               |
| ---------- | ----------------------------------------------------------------------------- |
| Route      | `/admin/registration`                                                         |
| Navigation | [S30](S30-administration.md) → “Sign-up”; sub-page with Back, on desktop too. |

## Purpose

Decide who can create a user account on this FinTrack.

## Layout

- Heading “Who can create a user account?” with one choice:
  - “Open – Anyone with the address of this FinTrack can create a user account.”
  - “Invite only – New accounts can be created with an invitation link.”
  - “Closed – Even an invitation link doesn’t create a new account.”, or while “Allow new accounts” is on: “Closed – New accounts are only possible with a household invitation.”
- Group “Household invitations” with the switch “Allow new accounts”. Footer: “When on, every household member who may invite can bring new people onto this FinTrack.” Hidden in the mode “Open”, where it has no effect.

## Rules

- Only for the administrator; for everybody else “No access”, as on S30.
- **Choice and switch are saved at once** (toast “Saved”), one change at a time: until the answer is there, the page shows the new value and nothing can be changed. The focus stays where it was.
- **It fails:** the old value is back, and `pn-banner tone="danger"` “Not saved” with “Retry” stands at the top.
- **Nothing is sent again by itself**, neither after [D02](D02-dialog-sign-in-again.md) (“You’re signed in again, but nothing has been changed yet.”) nor after a lost answer. Then the page reads what is true: if the change is there, it has worked.
- After a change the app reads `GET /api/config` again, so that S30 and the pages without a session know the new mode.
- The choice is a radio group: one tab stop, arrow keys, and the browser says which mode is chosen.
- Offline as on S30. A page that is already open stays; nothing can be changed.

## Data

- `GET` and `PATCH /api/admin/registration` ([API](../api.md)); a change sends only what has changed.

## Implementation status

- Built in `features/admin/registration-page.ts`.

## States

Loading, error, no access and offline as in [`states.md`](states.md).

## Pane components

Pane 0.3.0: `pn-nav-bar mode="inline"`, `pn-icon-group`, `pn-section-header`, `pn-card`, `pn-radio-group`, `pn-list` / `pn-list-row`, `pn-switch`, `pn-banner`, `PnToast.show()`.

Pane candidate: a choice whose options have a title and an explanation. `pn-list-row [selected]` looks like it, but is a button for each row, says `aria-current` and is a tab stop each; `pn-radio-group` is one tab stop and says “checked”, but its label is one line of plain text. FinTrack puts both into the label, with a dash between them.
