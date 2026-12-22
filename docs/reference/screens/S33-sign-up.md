# S33 · Sign-up

Source: design 1.2.0 of the instance administration, 21 Dec 2026 (private, not part of the repository). Decisions: [ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md), [ADR 0030](../../adr/0030-instance-administration.md).

|            |                                                                               |
| ---------- | ----------------------------------------------------------------------------- |
| Route      | `/admin/registration`                                                         |
| Navigation | [S30](S30-administration.md) → “Sign-up”; sub-page with Back, on desktop too. |

## Purpose

Decide who can create a user account on this FinTrack, and see the open invitations to it.

## Layout

- Choice “Who can create a user account?” (`ft-choice-list`, the question is its small header): one row per mode with its explanation below, the chosen one marked with `check`:
  - “Open” – “Anyone with the address of this FinTrack can create a user account.”
  - “Invite only” – “New accounts can be created with an invitation link.”
  - “Closed” – “Even an invitation link doesn’t create a new account.”, or while “Allow new accounts” is on: “New accounts are only possible with a household invitation.”
- “Invitations”: the open ones, newest first. Each row (`mail`): the note, or “No note”, and “Valid until {date}”. None: `pn-empty-state` (`mail`) “No open invitations” – “Create a link for each person you want to invite.” Below it “Create invitation” (`tinted lg block`, `plus`), not in the mode “Closed”.
- In the mode “Closed” the section is there only while there are open ones, below `pn-banner tone="info"` “Open invitations don’t work while sign-up is closed.”
- Group “Household invitations” with the switch “Allow new accounts”. Footer: “When on, every household member who may invite can bring new people onto this FinTrack.” Hidden in the mode “Open”, where it has no effect.

## Actions

- Create invitation → [B35](B35-create-invitation.md)
- Invitation → [B36](B36-open-invitation.md)

## Rules

- Only for the administrator; for everybody else “No access”, as on S30.
- **Choice and switch are saved at once** (toast “Saved”), one change at a time: until the answer is there, the page shows the new value and nothing can be changed. The focus stays where it was.
- **It fails:** the old value is back, and `pn-banner tone="danger"` “Not saved” with “Retry” stands at the top.
- **Nothing is sent again by itself**, neither after [D02](D02-dialog-sign-in-again.md) (“You’re signed in again, but nothing has been changed yet.”) nor after a lost answer. Then the page reads what is true: if the change is there, it has worked. If that read fails too, “Not saved” stays until a later one shows the change. If the page is left before that, the app reads its own configuration (`GET /api/config`) again.
- After a change, also one that only a later read shows, the app reads `GET /api/config` again, so that S30 and the pages without a session know the new mode.
- The choice is a radio group: one tab stop, arrow keys, and the browser says which mode is chosen. The explanation is the description of its mode, and it wraps.
- The note wraps, also in the middle of a very long word.
- Offline as on S30. A page that is already open stays; nothing can be changed.

## Data

- `GET` and `PATCH /api/admin/registration` ([API](../api.md)); a change sends only what has changed.
- `GET /api/admin/invitations`, read together with the settings.

## Implementation status

- Built in `features/admin/registration-page.ts`.

## States

Loading, error, no access and offline as in [`states.md`](states.md).

## Pane components

Pane 0.3.0: `pn-nav-bar mode="inline"`, `pn-icon-group`, `pn-section-header`, `pn-list` / `pn-list-row`, `pn-switch`, `button[pnButton]`, `pn-banner`, `pn-empty-state`, `PnToast.show()`.

FinTrack-own: `ft-choice-list` ([building blocks](_foundations.md#fintrack-own-building-blocks-and-pane-candidates)).
