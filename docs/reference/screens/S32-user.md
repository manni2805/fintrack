# S32 · User

Source: design 1.2.0 of the instance administration, 21 Dec 2026 (private, not part of the repository). Decision: [ADR 0030](../../adr/0030-instance-administration.md).

|            |                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Route      | `/admin/users/:userId`                                                                                                          |
| Navigation | [S31](S31-users.md) → row; sub-page with Back. The title is “Users”, the person’s name is the heading (`h2`) of the first card. |

## Purpose

See the state of one user account and help its owner with access, without seeing their finances.

## Layout

1. Card: initials (`pn-avatar size="lg"`), name, e-mail address, badges “Administrator” / “Deactivated”.
2. Group “User account”: “Created” (date), “Last sign-in” (“Today, 04:21” or “Never”), “Sign-in method” (“Password”, or “Without password”), “Two-factor sign-in” (“On” / “Off”), “Signed-in devices” and “Households” (numbers). Footer, not for the own account: “You don’t see this person’s financial data.”
3. For another person, group “Access”:
   - “Create password link” (`key`) – “Lets the person set a new password themselves”; not while deactivated, and not for an account without a password
   - “Reset second factor” (`shield`) – “For a lost phone without recovery codes”; only while the person has one
   - “Sign out everywhere” (`logout`), without an arrow, because it opens no sheet and only asks; with no signed-in device it leads nowhere and says “Not signed in anywhere right now”.
4. “Deactivate user account” (`tinted`, `lock`) or “Activate user account” (`tinted`, `check-circle`), then “Delete user account and data” (`destructive`, `trash`), each `lg block`.
5. For the own account, instead of 3 and 4: `pn-banner tone="info"` “This is you” – “You manage your password, second factor and user account in your profile.”

## Actions

- Create password link, Reset second factor, Delete user account and data → [B34](B34-account-action.md)
- Sign out everywhere → “Sign out everywhere?” – “{name} has to sign in again on all devices.” – “Cancel” / “Sign out” → toast “Signed out on all devices”
- Deactivate user account → “Deactivate user account?” (`destructive`) – “{name} will be signed out everywhere and can’t sign in any more. The data is kept.” – “Cancel” / “Deactivate” → toast “User account deactivated”
- Activate user account → at once, toast “User account activated”

## Rules

- Only for the administrator; for everybody else “No access”, as on S30.
- What deactivating means – sessions, reset links, households, savings rates – is in [ADR 0030](../../adr/0030-instance-administration.md). The person learns about it at the sign-in ([A03](A03-sign-in.md)).
- After every action the user is read again, so the page shows what is true.
- An action that did not work: `pn-banner tone="danger"` “Not saved” with the reason and “Retry” above “Access”. It goes as soon as the account is as it was wanted.
- **Lost answer:** the user is read again. If the account is as wanted, the action has worked, and the toast says so; otherwise “Not saved”. Nothing is sent again by itself, also not after [D02](D02-dialog-sign-in-again.md): “You’re signed in again, but nothing has been changed yet.”
- The account is gone (`404`), when the page opens or as the answer to an action: `pn-empty-state` (`user`) “User account not found” – “The user account has been deleted.” with “Back”.
- `403`: the app reads the session again. If the role has gone to somebody else, “No access” replaces the page.
- Focus: back to what was pressed. “Deactivate” and “Activate” are one button, so it stays there; a row that leads nowhere any more gives the focus to the title.
- Offline: nothing is kept (S30). A page that is already open stays, with its actions disabled; the offline line at the top explains them.

## Data

- `GET /api/admin/users/:userId`; `POST …/sign-out`, `…/deactivate`, `…/activate` → `204`, also if there is nothing to change ([API](../api.md))

## Implementation status

- Built in `features/admin/user-page.ts`.
- The labels of the rows wrap on a small phone instead of being cut. A date that does not fit next to its label stands below it in one piece (`ft-long-value-row`, as on S34).
- Dates follow the formats of the app: “Created” has a year only if it is not this one.

## States

Loading, error, no access and offline as in [`states.md`](states.md).

## Pane components

Pane 0.3.0: `pn-nav-bar mode="inline"`, `pn-icon-group`, `pn-card`, `pn-avatar`, `pn-badge`, `pn-list` / `pn-list-row`, `button[pnButton]`, `pn-banner`, `pn-empty-state`, `PnDialog.confirm()`, `PnToast.show()`.
