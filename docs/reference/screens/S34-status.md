# S34 · Status

Source: design 1.2.0 of the instance administration, 21 Dec 2026 (private, not part of the repository). Decisions: [ADR 0018](../../adr/0018-configuration-from-the-environment.md), [ADR 0020](../../adr/0020-client-address-and-rate-limits.md), [ADR 0030](../../adr/0030-instance-administration.md#the-status).

|            |                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------- |
| Route      | `/admin/status`                                                                                |
| Navigation | [S30](S30-administration.md) → “Status and configuration”; sub-page with Back, on desktop too. |

## Purpose

See whether FinTrack is set up correctly, without opening a shell. Nothing can be changed here; the only action is a test mail.

## Layout

Intro: “Change settings that show a variable name in your .env. Then run “docker compose up -d”.” A row whose value comes from the environment shows the name of the variable below its title.

| Group             | Row                         | Value                               | Variable         |
| ----------------- | --------------------------- | ----------------------------------- | ---------------- |
| Sign-in           | Local sign-in               | On                                  | –                |
|                   | Two-factor sign-in          | “Optional” / “Required”             | `AUTH_LOCAL_MFA` |
| Mail              | Server                      | `host:port`                         | `SMTP_HOST`      |
|                   | Sender                      | address                             | `SMTP_FROM`      |
| Network           | Address of the instance     | host, with its port if there is one | `APP_URL`        |
|                   | Your detected address       | the address of this request         | –                |
| Database and jobs | PostgreSQL                  | Connected                           | –                |
|                   | Size of the database        | e.g. 48 MB                          | –                |
|                   | Savings rates last executed | “Today, 07:22”, or “Never”          | –                |

- With mail, below its rows: “Send me a test mail” (`tinted lg block`, `send`) and “Goes to {address}.”, the address of the administrator.
- Without mail, instead of its rows: `pn-banner tone="info"` “Mail is not set up” – “FinTrack works without it. You pass on invitations and password links as links.”
- Every request comes from the gateway: `pn-banner tone="warning"` “IP check has no effect” – “All requests come from the same address. Blocking after failed attempts then hits everyone at once.” above the rows of the network.
- Footer of the network, always: “If your address is wrong, your reverse proxy is missing in TRUSTED_PROXIES.” The check does not find a proxy on another machine.
- Footer of the last group: “FinTrack does not create backups itself. Back up the database regularly; the documentation explains how.”

## Actions

- Send me a test mail → toast (`success`) “Test mail sent. Check your inbox.” The button shows `loading` until the mail server has answered, up to 20 seconds; a second mail is not possible meanwhile, also not after leaving the page and coming back.

| What happens                                         | What the page says                                                                                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The mail server does not take it (`503`)             | Toast (`warning`) “The test mail didn’t reach the mail server. Check the SMTP values.” Not the text of `MAIL_DELIVERY_FAILED`, which speaks of an invitation. |
| More than 5 in an hour (`429`)                       | The usual text with the waiting time.                                                                                                                         |
| Mail is off by now (`409 MAIL_DISABLED`)             | The page reads the status again and shows “Mail is not set up”.                                                                                               |
| No answer                                            | Toast (`warning`) “No answer from FinTrack. The test mail may have been sent. Check your inbox before you try again.”                                         |
| Signed in again ([D02](D02-dialog-sign-in-again.md)) | Toast (`warning`) “You’re signed in again, but the test mail hasn’t been sent.”                                                                               |

## Rules

- Only for the administrator; for everybody else “No access”, as on S30.
- **Never a secret:** no password, no pepper, no access to the database, not even whether one is set, and not `SMTP_USER`.
- Without the database there is no answer at all, so “Connected” is the only value.
- Nothing is cut. An address or a time that does not fit next to its title stands below it, and breaks only if it is longer than the row.
- Names of variables, files and commands are monospace, stay in one piece and are left alone by a translation of the browser (`translate="no"`), and so are the addresses.
- The last run is the last one in which no savings rate failed.
- The test mail is never sent again by itself.
- Offline as on S30. A page that is already open stays; the test mail is not possible.

## Data

- `GET /api/admin/status` and `POST /api/admin/test-mail` ([API](../api.md)); the address is that of the session.

## Implementation status

- Built in `features/admin/status-page.ts`; `code-text.ts` sets the names in a text.

## States

Loading, error, no access and offline as in [`states.md`](states.md).

## Pane components

Pane 0.3.0: `pn-nav-bar mode="inline"`, `pn-icon-group`, `pn-list` / `pn-list-row`, `pn-section-header`, `pn-banner`, `button[pnButton]`, `PnToast.show()`.

Pane candidate: a value of `pn-list-row` that moves below the title when it does not fit. Pane gives it 45 % of the row and breaks an address in the middle.
