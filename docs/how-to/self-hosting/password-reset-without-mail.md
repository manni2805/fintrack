# Invite people and reset passwords without mail

Without SMTP ([ADR 0001](../../adr/0001-optional-smtp-mail.md)) FinTrack sends no mail. As the administrator you create the links yourself, in FinTrack or with a command in the `api` container, and pass them on by a channel you trust – a messenger, in person, on paper. This guide shows both tasks: inviting a new user in registration mode `invite`, and letting a user who forgot their password set a new one.

In FinTrack you need nothing but your sign-in as the administrator. For the commands you need shell access to the host that runs FinTrack's Docker Compose project. Whoever can run commands in the `api` container is the operator of the instance; the commands ask for nothing else.

## Before you start

- FinTrack runs (`docker compose ps` shows `api` as healthy) and the migrations of the current release have run.
- `APP_URL` in `.env` is the address users open ([Configure FinTrack](configuration.md#public-address-app_url)). The links are built from it; with a wrong `APP_URL` they lead nowhere.
- Run the commands in the directory of your `compose.yaml`.

## Invite a new user

In FinTrack, as the administrator:

1. Open **Administration** → **Sign-up** and choose **Create invitation**. The **+** under **Administration** → **Users** does the same.
2. If you like, add a note, which only you see, and an e-mail address. With an address, only this address can use the link.
3. Choose **Create link**, then **Copy link**, and send it to the person. FinTrack shows it only now.

Below **Invitations** you see the open ones. Tap one to withdraw it: its link stops working at once.

The command does the same from the server. An invitation made with it is in that list too, without a note.

1. Create the invitation. To bind it to one e-mail address (recommended), add `--email`:

   ```sh
   docker compose exec api node dist/cli.js invite --email lena@example.org
   ```

   Without `--email`, anyone who has the link can use it – once.

2. The command prints one line, the link, for example `https://fintrack.example.org/invitation#token=…`, and on the next lines when it expires (after 7 days). **The link is shown only this once**; FinTrack stores only a hash of it. If you lose it, create a new one.
3. Send the link to the person. Opening it shows the sign-up form; the account is created with the invited address (a bound invitation refuses any other address).

The invitation is used up when the account is created. If the command notes that the registration mode is not `invite`: in `open` mode anyone can sign up anyway, in `closed` mode nobody can – not even with an invitation.

## Reset a forgotten password

The administrator can create this link in FinTrack as well: “Administration” → “Users” → the person → “Create password link”, with their own password (and code). FinTrack shows the link once; the person is then told about it in the app and, with SMTP, by mail. The command below does the same from the server and tells nobody.

Whoever may create such a link and remove a second factor could sign in as that person. FinTrack cannot prevent it, because the operator has the database anyway. It records both.

1. Make sure the request really comes from the account's owner – the link lets whoever has it take over the account.
2. Create the reset link for the account's e-mail address:

   ```sh
   docker compose exec api node dist/cli.js reset-link lena@example.org
   ```

3. The command prints the link, for example `https://fintrack.example.org/reset-password#token=…`. It works **once** and for **24 hours**; creating another link for the same account makes the older one stop working.
4. Send the link to the person. They choose a new password; afterwards **every** session of the account is signed out, on all devices, and they sign in with the new password.

If the address has no account or the account is deactivated, the command says so and creates nothing.

A new password does not remove a second factor. If the person also lost the phone and the recovery codes, see [A user lost the phone](two-factor-sign-in.md#a-user-lost-the-phone).

If the administrator is gone for good, [make somebody else the administrator](administrator-is-gone.md).

## If something goes wrong

| Message or exit code                                            | Meaning and fix                                                                                                                      |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Exit code `2` and the usage text                                | Wrong command, option or e-mail address; check the spelling. `docker compose exec api node dist/cli.js help` lists the commands.     |
| `Invalid configuration:` with a list of variables               | The `api` container lacks `APP_URL` or a `DATABASE_*` variable; see the [configuration reference](../../reference/configuration.md). |
| `Failed: The database schema is not up to date: …`              | The migrations of this release have not run: `docker compose up -d` runs them before the API starts.                                 |
| `Failed: The database is newer than this version of …`          | An older version runs on the database of a newer one; see [Go back to the version before](update.md#go-back-to-the-version-before).  |
| `Failed:` with an error name                                    | The database is not reachable; check `docker compose ps` and `docker compose logs postgres`.                                         |
| The person sees “Link expired” or “This invitation isn’t valid” | The link was used, expired or replaced by a newer one. Create a new one.                                                             |

Every link created is recorded in the audit log (`invitation.app.created`, `auth.password.resetLinkCreated`), and so is every invitation withdrawn (`invitation.app.revoked`), without the token or the address; using a reset link is recorded as `auth.password.reset`. The administrator sees the first three in FinTrack under “Administration” → “Log”; what was made with a command here is there as done by “Command line”.

## Related

- [CLI reference](../../reference/api.md#cli)
- [Configure FinTrack](configuration.md#registration): registration mode
- With SMTP configured ([Configure FinTrack → Mail](configuration.md#mail-smtp)), users request a reset link themselves on “Forgot password” and managers of a household can invite by e-mail. The commands here keep working as a fallback, for example for a user who no longer receives mail at the account's address.
