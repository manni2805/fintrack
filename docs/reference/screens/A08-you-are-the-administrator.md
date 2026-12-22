# A08 · You are the administrator

Source: design 1.2.0 of the instance administration, 21 Dec 2026 (private, not part of the repository). Decision: [ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md).

|            |                                                                                                                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Route      | `/setup/done`                                                                                                                                                                                                                   |
| Navigation | Once, after [A00](A00-instance-setup.md); with `AUTH_LOCAL_MFA=required` after [A07](A07-required-two-factor-setup.md). No tab bar, no sidebar, no Back. Opened any other way, or reloaded, it leads to [S01](S01-overview.md). |

## Purpose

Tell the person who has just created the first user account what the role means, and let them decide who can join.

## Layout

- Icon `sliders` on an `accent-tint` tile, title “You are the administrator”, “You created the first user account of this FinTrack.” (`ink-muted`)
- Three points:
  - `users` “Users and invitations” – “You decide who can create a user account.”
  - `server` “Status of the instance” – “You see whether mail, network and database work.”
  - `eye-off` “No financial data of others” – “Accounts and savings goals of other people stay invisible to you.”
- “Who can create a user account?”: “Open”, “Invite only”, “Closed”, the active one with a check, without an explanation. Below it: “You can change this later under “Administration”.”
- “Continue” (`filled lg block`)

## Actions

- Choice → saved at once, toast “Saved”
- Continue → S01, there the offer to install FinTrack ([B28](B28-install-app.md)) as after every first sign-in

## Rules

- **Once.** The page is due as soon as the setup has succeeded, also if the administrator has to sign in on [A03](A03-sign-in.md) first because the new session could not be read. That is known in memory only, and it is over as soon as the page has opened. Whoever closes the app here finds everything on [S30](S30-administration.md). Somebody who gets the role later does not see it.
- The choice starts with the stored mode (`REGISTRATION_MODE` at the first start, default `invite`). Leaving without a choice changes nothing, and choosing the active one sends nothing.
- One change at a time: until the answer is there, the page shows the new choice and it cannot be changed. The focus stays where it was.
- **It fails:** the old choice is back, and `pn-banner tone="danger"` “Not saved” with “Retry” stands above it. “Continue” works in any case; if the page has been left by then, a toast says that the choice is not saved.
- **Nothing is sent again by itself**, neither after [D02](D02-dialog-sign-in-again.md) nor after a lost answer. Then the page reads what is true: if the change is there, it has worked.
- The choice is a group of native radios (`ft-choice-list`, as on [S33](S33-sign-up.md)): one tab stop, arrow keys, and the browser says which one is chosen.
- That two-factor sign-in is recommended says the banner on S30, not this page.
- Offline: the offline line; nothing can be chosen, “Continue” works.

## Data

- `GET /api/config` (read at the start of the app) for the mode, and again after a change
- `PATCH /api/admin/registration`; `GET /api/admin/registration` only after a lost answer ([API](../api.md))

## Implementation status

- Built in `features/auth/setup-done-page.ts`. `SignInFlow` (`core/auth/`) knows whether the page is due, `setupDoneGuard` asks it.

## States

Saving, error and offline as in [`states.md`](states.md).

## Pane components

Pane 0.3.0: `pn-icon`, `pn-list` / `pn-list-row`, `pn-banner`, `button[pnButton]`, `PnToast.show()`.

FinTrack-own: `ft-choice-list` ([building blocks](_foundations.md#fintrack-own-building-blocks-and-pane-candidates)).
