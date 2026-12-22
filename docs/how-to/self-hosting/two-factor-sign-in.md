# Two-factor sign-in

Users can protect their account with a second factor: an authenticator app that shows a new six-digit code every 30 seconds, and ten single-use recovery codes for the day the phone is gone ([ADR 0024](../../adr/0024-mfa-for-local-sign-in.md)). Each user sets it up in their own profile ([guide for users](../two-factor-sign-in.md)). This guide shows what you do as the operator: make it mandatory, and help a user who lost both.

## Make the second factor mandatory

1. Tell your users: at their next sign-in they need an authenticator app on their phone.
2. In `.env`, set

   ```dotenv
   AUTH_LOCAL_MFA=required
   ```

3. Run `docker compose up -d`. It takes effect as soon as the API has restarted:
   - Everyone who is signed in without a second factor is signed out.
   - After the password, FinTrack asks them to set up the authenticator app before anything else opens. The same goes for new accounts and the instance setup.
   - Users who already have a second factor notice nothing.

The variable is read at every start and not stored in the database. To make it voluntary again, set `optional` (the default) and run `docker compose up -d`; second factors that exist stay on. Any other value stops the API with a message.

Whoever knows the password of an account **without** a second factor can be the first to set one up. If you suspect that a password has leaked, reset it before you switch to `required`.

## A user lost the phone

With a recovery code, they need no help: it works instead of the six digits at sign-in and when they replace the authenticator. Each code works once.

Without recovery codes, the administrator can remove the second factor in FinTrack: “Administration” → “Users” → the person → “Reset second factor”, with their own password (and code). The person is told about it in the app and, with SMTP, by mail. Together with a reset link this would let the administrator sign in as that person; FinTrack cannot prevent that, but it records both ([ADR 0030](../../adr/0030-instance-administration.md#the-limit-of-the-role)).

From the server, for example if the administrator lost the own phone:

1. Make sure the request really comes from the account's owner. You are about to remove the protection that a stolen password cannot pass.
2. Remove the second factor. Run this in the directory of your `compose.yaml`:

   ```sh
   docker compose exec api node dist/cli.js mfa-reset lena@example.org
   ```

3. The command removes the authenticator and the recovery codes and signs the account out on all devices. It prints no link, and the password stays as it is.
4. The person signs in with their password and sets up the new phone. With `AUTH_LOCAL_MFA=required` FinTrack asks for that at once.

If this person is the administrator and cannot be reached, [make somebody else the administrator](administrator-is-gone.md).

If they forgot the password too, also [create a reset link](password-reset-without-mail.md#reset-a-forgotten-password). A password reset alone never removes the second factor.

The command answers `This account has no second factor. Nothing was changed.` (exit code `1`) if there is none. The other messages are the same as for [the other commands](password-reset-without-mail.md#if-something-goes-wrong). The audit log records it as `auth.mfa.reset`; in FinTrack the administrator sees “Second factor reset” under “Administration” → “Log”.

## A code is refused although it is right

- **The clock.** Codes depend on the time. FinTrack accepts the code before and after the current one, so phone and server may differ by about 30 seconds. Check that both set their time automatically.
- **Too many attempts.** After 5 wrong codes in 15 minutes, or 30 in a day (from 0:00 UTC), FinTrack refuses the codes of the authenticator app until that time is over. A recovery code still works. The administrator sees the attempts under “Administration” → “Log” → “Failed attempts”, as “Wrong code” with time and client address. If the user did not try that often, someone else knows the password: they should sign in with a recovery code and change the password, or you [create a reset link](password-reset-without-mail.md#reset-a-forgotten-password). Neither a new password nor `mfa-reset` lifts the block: an app that is set up again works from the next day on, its new recovery codes at once.
- **The pepper.** The secret of the authenticator is encrypted with a key made from the pepper. After a lost pepper, or a rotation that ended before the user signed in, only a recovery code or `mfa-reset` helps; the API logs at every start how many users that concerns ([Pepper and its rotation](configuration.md#pepper-and-its-rotation)).

## Related

- [Configuration reference](../../reference/configuration.md): `AUTH_LOCAL_MFA`
- [CLI reference](../../reference/api.md#cli)
