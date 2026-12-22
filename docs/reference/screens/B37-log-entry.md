# B37 · Log entry

Source: design 1.2.0 of the instance administration, 21 Dec 2026 (private, not part of the repository). Decision: [ADR 0030](../../adr/0030-instance-administration.md#the-log).

Sheet (declarative `pn-sheet`), opened from a row of [S35](S35-log.md). Read-only, without buttons; closed by X, swipe or a tap outside.

## Purpose

Everything the log knows about one event.

## Content

Title: the event as on S35, for example “Sign-in failed”. One list:

| Row                   | Value                                                      | Shown                                  |
| --------------------- | ---------------------------------------------------------- | -------------------------------------- |
| Time                  | day and time                                               | always                                 |
| User account          | name, “Deleted user account” or “Unknown user account”     | the event is about an account          |
| Done by               | name, “Command line” or “Deleted user account”             | events of the group “Administration”   |
| Before / Now          | “Open”, “Invite only”, “Closed”                            | “Sign-up changed”, if the mode changed |
| Household invitations | “New accounts allowed” / “No new accounts”                 | “Sign-up changed”, if that changed     |
| IP address            | the client address                                         | if it was recorded                     |
| Identifier            | the action, for example `auth.signIn.failed`, in monospace | always                                 |

## Rules

- Who “User account” is: see [S35](S35-log.md#rules). An event about no account has no such row.
- “Done by”: the name; an event of the command line (`origin` `cli`) “Command line”; otherwise the account does not exist any more, so “Deleted user account”. That is also so when somebody deleted their own account ([B26](B26-delete-account.md)).
- An action the app does not know has its identifier as the title. “Done by” is there if the API says who it was.
- The day is in words as on S35: “Yesterday, 07:21”, later “17 December, 07:21”. Day and time are in the time zone and the language of the reader.
- Address and identifier can be selected, wrap wherever they have to, and are never translated by the browser (`translate="no"`).
- No device, no browser and no reason of a failed sign-in: the API does not send them.
- After a reload the sheet is closed. If the list is read again or the connection goes while it is open, it stays. If the role goes to somebody else, it goes with the page.
- Focus: back to the row.

## Data

- The entry that S35 has loaded; no request of its own.

## Implementation status

- Built in `features/admin/log-entry-sheet.ts`.
- A value that does not fit next to its label stands below it (`ft-long-value-row`), instead of breaking at Pane's 45 % of the row. The identifier is in `footnote` and breaks after its dots first.

## Pane components

Pane 0.3.0: `pn-sheet`, `pn-list` / `pn-list-row`.
