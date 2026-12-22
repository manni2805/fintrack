# 6 Runtime view

The scenarios that show the security-relevant runtime behaviour. Everything else follows the screen descriptions.

## Sign-in with session and CSRF

![Sign-in](../diagrams/runtime-sign-in.svg)

Source: [`runtime-sign-in.d2`](../diagrams/runtime-sign-in.d2). `GET /api/auth/csrf` creates the anonymous pre-session that carries the CSRF token for the sign-in form – the one deliberate `GET` with a side effect. A successful sign-in replaces it with a new session (rotation); the web app then fetches the CSRF token bound to the new session and loads the user with `GET /api/auth/me`, which also applies the account's theme and language (the language for the session only). Before the password is checked, the attempt is counted per client address and then per account in PostgreSQL; over a limit the API answers `429` with `Retry-After` without checking the password. Success and failure are written to the audit log (without the address typed). Details: [ADR 0012](../adr/0012-passwords-and-sessions.md), limits in the [API reference](../reference/api.md#rate-limits).

## Sign-in with a second factor

![Sign-in with a second factor](../diagrams/runtime-sign-in-mfa.svg)

Source: [`runtime-sign-in-mfa.d2`](../diagrams/runtime-sign-in-mfa.d2). After the right password the browser is not signed in yet: the new session row names the user only in `pending_user_id`, so every endpoint that needs a user answers `401`; only those below `/api/auth/mfa` accept it. The attempt is counted before the code is checked, so simultaneous requests cannot try more codes than allowed. A code of the authenticator app moves `last_step` forward and a recovery code sets `used_at`, both with a conditional update in the transaction that starts the session: a code works once.

A user without a second factor on an instance with `AUTH_LOCAL_MFA=required` gets a pending sign-in of the other purpose, after sign-in, sign-up and setup alike. `POST /api/auth/mfa/enrolment` returns the secret, the first code at `…/confirm` completes the sign-in and returns the recovery codes. Details: [ADR 0024](../adr/0024-mfa-for-local-sign-in.md).

## Sign-up with an app invitation

The administrator creates the invitation in the app (B35, `POST /api/admin/invitations`, [ADR 0030](../adr/0030-instance-administration.md#sign-up)) or with `docker compose exec api node dist/cli.js invite --email <address>`; FinTrack stores the SHA-256 of a new 256-bit token and shows `APP_URL/invitation#token=…` once. The invitee opens the link; the web app reads the token from the fragment (it never reaches a server log), fetches a pre-session CSRF token and asks `POST /api/invitations/preview` whether sign-up is allowed. `POST /api/auth/register` counts the attempt per address, checks the registration mode, the invitation and the bound address, the password policy and whether the address is taken; then one transaction checks the registration mode again under the lock of the settings, creates the user, the private household, the membership and the preferences, marks the invitation accepted with a conditional update – a second, simultaneous request finds it used and gets `404`, and so does a sign-up whose invitation the administrator withdraws at the same moment – writes the audit events and replaces the pre-session with a new session. Details: [ADR 0010](../adr/0010-instance-setup-and-registration-mode.md), [ADR 0012](../adr/0012-passwords-and-sessions.md).

## Household invitation by link

An admin creates an invitation in a shared household (`POST /api/households/:hid/invitations`); the household guard checks the membership and the policy, the service checks again under the lock of the household row, stores the SHA-256 of a new 256-bit token and returns `APP_URL/invitation#token=…` once. The invitee opens the link; `POST /api/invitations/preview` shows the household, the inviter and the permission and whether a signed-out visitor may sign up (ADR 0010). A signed-in user accepts with `POST /api/invitations/accept`; a new user signs up with the token. Both lock the household row, use the invitation with a conditional update, add the membership and make the household active in one transaction, so a token works once and never races a concurrent leave, dissolve or revoke.

## Password reset by mail

With SMTP the user enters the address on A04 and the web app sends it to `POST /api/auth/password/forgot` with a pre-session CSRF token. The API counts the request per client address and per address as typed and answers `204` at once. After the response a background task looks the account up, writes `auth.password.resetRequested`, and only for an existing account creates the 30-minute link (replacing an older unused one requested by mail, audited) and mails it to the stored address in the account's language. The user opens the link and continues as below. Because the response comes before the lookup, known and unknown addresses take the same time. Details: [ADR 0001](../adr/0001-optional-smtp-mail.md#implementation-notes-2026-12-12-mail-slice).

## Household invitation by e-mail

With SMTP an admin sends `{ canEdit, email }`. The API first counts the mail against the recipient limit. In one transaction, under the lock of the household row, it stores the invitation bound to the address and writes the audit event; after the commit it sends the mail with the link in the admin's language. If the SMTP server refuses, a second short transaction deletes the invitation (on renew: restores the old token) and records `invitation.household.mailFailed`, and the admin gets `503 MAIL_DELIVERY_FAILED`. No connection or lock is held while the SMTP server answers. The response never carries the link. Renewing works the same way with a new token. The invitee accepts with the account of exactly that address (`403 INVITATION_EMAIL_MISMATCH` otherwise).

## Password reset without mail

The administrator can create the same kind of link through the API (`POST /api/admin/users/:userId/password-reset-link`), after their own password and code; the person is then told in the app and, with SMTP, by mail ([ADR 0030](../adr/0030-instance-administration.md#the-limit-of-the-role)). The other way is the command line.

The instance admin runs `docker compose exec api node dist/cli.js reset-link <email>`. In one transaction the CLI deletes the account's older unused admin or CLI link, stores the hash of a new token (24 hours) and an audit event, then prints `APP_URL/reset-password#token=…` once. The user opens it (A04) and sends the token and a new password to `POST /api/auth/password/reset` with a pre-session CSRF token. After the rate limit, the token check and the password policy, one transaction marks the token used (conditional update, single use under concurrency), deletes the account's other unused link, stores the new hash with the current pepper, deletes **every** session of the account and writes the audit event; the user then signs in. A password change (B25) works the same way from a signed-in session, but checks the current password, keeps the user signed in with a new session and ends only the other ones. Details: [ADR 0001](../adr/0001-optional-smtp-mail.md), [ADR 0012](../adr/0012-passwords-and-sessions.md), [how-to](../how-to/self-hosting/password-reset-without-mail.md).

## E5: re-login while a form is open

![Re-login during input](../diagrams/runtime-relogin.svg)

Source: [`runtime-relogin.d2`](../diagrams/runtime-relogin.d2). The input never leaves memory; the replay uses the same client-generated id, so a save that reached the server before the 401 is not duplicated. Details: [ADR 0005](../adr/0005-re-login-during-input.md).

In the web app one HTTP interceptor (`core/api/api.interceptor.ts`) handles every `/api` request: it sends the session cookie, adds `X-CSRF-Token` to every request other than `GET`/`HEAD` (fetched once, again after `403 CSRF_INVALID` with one retry) and turns problem+json into an `ApiError`. A `401 UNAUTHENTICATED` of a signed-in user hands the request to `ReloginService`, which opens D02 once for all requests that fail meanwhile; they wait with their bodies in memory. After sign-in as the same user (new CSRF token, `GET /api/auth/me`) each request is sent again – reads too, but not one marked `NO_REPLAY`, whose caller gets the `401` and asks the user again (deleting the user account, B26; leaving or dissolving a household, S13) –, and the screen keeps what it showed: the appearance and language of `/me` are not applied again, as they may be older than a choice whose write is sent again. A different user signing in, or Discard input, rejects them with a `SessionOverError`, for which no caller shows a message: the offline cache is cleared and the forms are closed. Sign-in, sign-up, setup, reset, sign-out and `GET /api/auth/me` never open the dialog.

**Late answers:** when the session ends in the app (sign-out, Discard input, another user takes over), the interceptor cancels every request of it that is still running; the caller gets a `401` without a code and D02 does not open. An answer can therefore never be stored for the next user or sign somebody in again, and no service has to check that itself. Requests that are steps of a session themselves (sign-in, sign-out, the check at start) go on. The server may still carry out a change that was on its way.

## A payout restarts a goal

A member withdraws the rest of a repeating goal (`POST /api/households/:hid/bookings`, B04). The household guard checks `goals.write`; the service checks the membership again under the lock of the household row and hands the write to the ledger (`BookingLedger`), which every write of a booking uses. It reads the goal with its saved amount, refuses a withdrawal of more than is saved, stores the booking and, because the saved amount went from above 0 to exactly 0, writes the `goal_cycle` row, raises `cycle_no` and moves the due date on – all in one transaction. The answer carries the goal as it is now and the event `cycleRestarted`, which the web app shows as a toast. Deleting that payout while the new cycle is still empty reopens the cycle; “Undo” completes it again. A second payout that waited for the lock finds the new, empty cycle and gets `WITHDRAWAL_EXCEEDS_SAVED`.

## The daily run and the reminders

![Daily run](../diagrams/runtime-daily-run.svg)

Source: [`runtime-daily-run.d2`](../diagrams/runtime-daily-run.d2). At the start of the API for every household, and then for each household every day when it is 06:00 in its time zone ([ADR 0031](../adr/0031-time-zone-per-household.md); the timer looks at every quarter of an hour, and compares what the clocks show, so days of 23 and 25 hours keep the hour) `RatesRun` books the due savings rates and then starts `NotificationsRun`. Each run holds an advisory lock of its own, so a second API process skips it. The savings rates make one `rateExecuted` per rate and run (with the number and total after a catch-up) and `goalReached` in the transaction of the booking, and a run in which none failed leaves its time in `job_run`, for the status of the administration; the reminders then see the rates as the run left them. Per household, in one transaction under the household lock (so a membership cannot end in between), the reminder run reads the members with their rights and settings and makes `rateReminder`, `goalDue` and `accountAttention` (only for a check that became due in the last 7 days) for the members who may see the area, have the kind on and chose a lead time long enough. The dedupe key (user, kind, subject, day) makes a second run, a restart or the next morning harmless, and the newest 80 per user are kept, by a prune that skips rows other transactions hold instead of waiting for them. A household that fails is logged with the error name only and made up for by the next run. Details: [ADR 0025](../adr/0025-savings-rates-run-in-the-api-process.md), [ADR 0026](../adr/0026-notifications-in-the-app.md).

## Offline read

![Offline read](../diagrams/runtime-offline-read.svg)

Source: [`runtime-offline-read.d2`](../diagrams/runtime-offline-read.d2). The interceptor `core/offline/offline.interceptor.ts` stands behind the one for the session and keeps the answers of listed addresses in IndexedDB. Without an answer from FinTrack – no connection, a `502`, `503` or `504` of a proxy, or 8 seconds of silence – it gives back the kept one, and the app counts FinTrack as unreachable: every page shows from when its data is, writes and exports are disabled. An answer of the API is never replaced. What the device does not have is asked for only after the check described below, so that it is known whose session answers.

**Start:** if `GET /api/config` or `GET /api/auth/me` gets no answer, the app starts with the user whose session was confirmed last on this device. If there is none, it shows “FinTrack can’t be reached”.

**Return:** `Reconnect` asks `GET /api/auth/me` before any other request is sent. The same user: `Connectivity.returned` makes the open page, the shell and the bell read again. `401`: everything is deleted and the sign-in opens (D02 if the session began in this tab). Another user: everything is deleted and the start page opens.

**Emptying** replaces the epoch in `localStorage` before anything else, which makes the data worthless at once and in every tab, and then deletes it; a start finds and deletes what was left. Writing checks user, epoch and rights in the same transaction. Details: [ADR 0014](../adr/0014-offline-read-only.md), [ADR 0028](../adr/0028-offline-cache-in-the-app.md).
