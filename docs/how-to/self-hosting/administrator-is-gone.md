# The administrator is gone

A FinTrack has exactly one administrator ([ADR 0030](../../adr/0030-instance-administration.md)): at first the person who did the setup.

The normal way to change that is the transfer: the administrator gives the role to another person in FinTrack: “Administration” → “Transfer administrator role”, with password and code. The other person needs an active account with [two-factor sign-in](../two-factor-sign-in.md), and so does the administrator. Nobody needs the server for it.

This guide is for the emergency: nobody can sign in as the administrator any more. You need shell access to the host.

Run the commands in the directory of your `compose.yaml`.

## Get back into the same account

If the person is still there, the role can stay where it is:

- forgotten password: [create a reset link](password-reset-without-mail.md#reset-a-forgotten-password);
- lost phone and recovery codes: [remove the second factor](two-factor-sign-in.md#a-user-lost-the-phone).

## Make somebody else the administrator

1. Choose an account that exists already and belongs to the person who runs this FinTrack from now on:

   ```sh
   docker compose exec api node dist/cli.js make-admin lena@example.org
   ```

2. The role moves at once. The new administrator does not have to sign in again. The previous one is signed out on all devices, keeps the account and all data, and can sign in as an ordinary user. Both find a notification about it in FinTrack.
3. If the command notes that the account has no second factor, the new administrator should [set one up](../two-factor-sign-in.md). The administrator can open the way into other accounts, so this one deserves the best protection.

If the account was deactivated, the command activates it and says so.

If somebody else used the previous administrator's account, also [reset its password](password-reset-without-mail.md#reset-a-forgotten-password).

| Message                                                           | Meaning and fix                                                      |
| ----------------------------------------------------------------- | -------------------------------------------------------------------- |
| `No account has this e-mail address.`                             | Check the spelling. Only an existing account can get the role.       |
| `This account is the administrator already. Nothing was changed.` | The role is right. The way back into the account is described above. |
| `This FinTrack is not set up yet: …`                              | Open FinTrack in the browser and [finish the setup](install.md).     |

The other messages are the same as for [the other commands](password-reset-without-mail.md#if-something-goes-wrong). The change is recorded in the audit log (`admin.role.transferred`), without the address. The new administrator sees it in FinTrack under “Administration” → “Log” as “Administrator changed”, done by “Command line”, and can check there who signed in before.

## The update stops because nobody is the administrator

Versions before the first release kept the role as a mark on the user. If somebody removed that mark in the database, the update cannot know who runs FinTrack, so the `migrate` service stops with `No user is the administrator of this FinTrack` and changes nothing.

1. Set the mark for the person who runs this FinTrack:

   ```sh
   docker compose exec postgres psql --username fintrack --command \
     "UPDATE app_user SET is_instance_admin = true WHERE email = 'lena@example.org'"
   ```

   It must answer `UPDATE 1`. With `UPDATE 0` no account has this address.

2. Start the update again: `docker compose up -d`.

If no account exists at all any more, [restore a backup](backup-and-restore.md).
