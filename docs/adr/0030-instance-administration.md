# 0030 – Instance administration

- Status: accepted
- Date: 2026-12-22
- Deciders: the owner (scope and screens of the administration, Design 1.2.0); security and architecture by Claude Code (delegated by the owner on 2026-12-07)

## Context and problem statement

FinTrack gets screens for the person who runs an instance: users, sign-up, status and a log. Until now the role was a mark on the user (`app_user.is_instance_admin`), set once by the setup ([ADR 0010](0010-instance-setup-and-registration-mode.md)). Nothing prevented two administrators or none, nobody could pass the role on, and a lost administrator could only be replaced with SQL. The administration also reaches into the accounts of other people, who keep financial data in FinTrack.

Who is the administrator, what may this person see and do, and what protects everybody else?

This ADR covers the whole administration. It is built in several pull requests; every section says what exists and what follows.

## Considered options

For the role:

1. Several administrators, as before
2. Exactly one, enforced by a partial unique index on the mark in `app_user`
3. Exactly one, as a reference in the single row of `instance_settings`

For the proof of sensitive actions:

1. The current password for every action of the administrator, as [ADR 0012](0012-passwords-and-sessions.md) said
2. The current password and, with a second factor, a code, but only for what gives access to an account or cannot be undone
3. No proof beyond the session

## Decision outcome

Chosen: exactly one administrator as a reference in `instance_settings` (option 3), and a proof for the four actions that need it (option 2).

### The role

**Built**

- `instance_settings.admin_user_id` refers to the administrator. A check requires it as soon as the setup is completed, and the foreign key has no delete action, so the administrator cannot be deleted. One column in one row cannot hold two people. A partial unique index would prevent two administrators, but not none.
- The setup writes it in the statement that records its completion.
- The role is read from the database on every request and is never kept in the session. Whoever loses it loses it at once, and whoever gets it needs no new sign-in. One function answers the question for everybody (`isAdministrator`). `user.isInstanceAdmin` in `GET /api/auth/me` only controls what the app shows.
- `@AdminOnly()` protects a controller below `/api/admin`: `401` without a session, `403 FORBIDDEN` for everybody else, `Cache-Control: no-store` on what it lets through and what it refuses. A test walks all routes and fails if one below `/api/admin` lacks it.
- The administrator cannot delete the own account before the role has moved (`409 LAST_INSTANCE_ADMIN`).
- `make-admin <email>` in the CLI is the emergency exit when nobody can get in as the administrator any more. It moves the role in one transaction, ends every session of the previous administrator and records `admin.role.transferred`. Access to the container is the authentication, as for the other commands. Both people are notified in the app; the previous one reads it at the next sign-in. It accepts an account without a second factor and recommends one: in an emergency a strict rule would only lead to SQL.
- The transfer in the app (`POST /api/admin/transfer`) always needs the current password **and** a code, so an administrator without a second factor sets one up first (`409 MFA_NOT_ENABLED`). The target must be active and have a confirmed second factor. Everything else gets the same answer (`409 TRANSFER_TARGET_INVALID`), before the password and again under the locks, before the code is used up.
- One transaction moves the role with one statement, so there is never a moment with two administrators or none. It locks `instance_settings` first and then both users by id. So a transfer, `make-admin`, a deactivation, a deletion and turning off the second factor of the target run one after the other, and the later one sees what the earlier one did.
- The previous administrator gets a new session in place of the one of the request, as after a password change. All other sessions of both people stay: the role is not in them.
- The new administrator may turn off the second factor afterwards. The start page of the administration shows its warning then, as for every administrator without one.
- In the app the transfer is a sheet of the administration (B38). The request is never repeated by itself; after a lost answer `GET /api/auth/me` tells who has the role, so nobody is told the wrong result. “Delete user account” leads the administrator there instead of asking for a password.

### The proof

**Built:** one service (`IdentityProof`) proves that a request comes from the signed-in user, in the order of [ADR 0024](0024-mfa-for-local-sign-in.md): a missing code first, which is not counted; then the password with the shared counters; only then the code, counted. In the transaction of the action, under the lock of the user, it checks the session and the password again and uses up the code. Deleting the own account and the changes of the own second factor (turn it off, new recovery codes, new authenticator) use it. The administrator proves it for:

- creating a password reset link,
- removing a second factor,
- deleting an account, with the same result as when the person deletes it, but with the administrator as the actor in the log,
- transferring the role, where the code is always needed.

What can never succeed (the own account, no such account, deactivated, nothing to reset, somebody who cannot get the role) is answered before the password, so no attempt is counted, and again under the locks. A refused proof is recorded as `admin.proof.failed`, without an actor. The counters are the shared ones: there is no extra limit for the administrator.

Deactivating, activating, signing somebody out, invitations and the settings of the sign-up need no proof. They can be undone and give nobody access to data.

**Remaining risk:** somebody at an unlocked device with an open administrator session can lock users out or open the sign-up. That is recorded in the log and can be undone. It is accepted, because a password for every switch would train people to type it without thinking.

### Privacy

**Built** with the users of the instance, and to be kept with every endpoint that follows:

- About a person the administrator sees the name, the e-mail address, when the account was created, the last sign-in, the way of signing in, whether a second factor is on, the number of sessions and the number of households. Ids and states the screens need come with it (administrator, deactivated). Nothing else.
- About an open invitation to the instance the administrator sees the note, the address it is bound to, when it was created and until when it is valid. Never the link. The note is personal data that the administrator wrote about somebody: it is in no log and not in the preview, and it goes with the invitation 30 days after that ended.
- In the log the administrator sees when somebody signed in and from which client address, also for failed attempts ([The log](#the-log)).
- No answer of the administration has amounts, accounts, savings goals or names of households. A test guards it (`admin-privacy.spec.ts`): it walks every `GET` below `/api/admin` and fails for a field that is not on its list.
- Answers of the administration are never kept on the device: `no-store`, and not in the offline cache ([ADR 0028](0028-offline-cache-in-the-app.md)).

### Deactivation

**Built**

- `app_user.deactivated_at` is checked at the sign-in, under the lock of the user, and in the query of every session lookup. Deactivating ends all sessions and pending sign-ins and blocks reset links, by mail and by link. It revokes the open household invitations the person sent, because a known link would let them in again with a new account. Data and memberships stay, and savings rates keep booking. Activating brings no session and no link back.
- The sign-in says that the account is deactivated only after the right password. Otherwise it would tell strangers which accounts exist. The attempt stays counted.
- `make-admin` activates the account it chooses, because nobody else could.
- If the only active manager of a shared household is deactivated, the longest-standing active member becomes a manager as well. The deactivated one keeps the role. Consequence: that member now sees areas that were hidden from members. Details: [ADR 0011](0011-household-permissions-and-isolation.md#implementation-deactivated-accounts-2026-12-22).
- Somebody who is activated becomes a manager of the shared households that have no active one, also through `make-admin`.
- Nobody else learns that somebody is deactivated, not even the members of a shared household.

### Changes by the administrator

**Built** for every change of another account:

- The own account answers `403` before anything is counted. The profile has these actions for oneself.
- The guard ran before a password that takes a while. So every change reads the role again in its transaction, under a lock of `instance_settings`, and answers `403` if it has moved.
- The rows of the administrator and of the person are locked by id, before anything is checked again.

### Sign-up

**Built:** the administrator changes who can create an account, without a password. The rules are in [ADR 0010](0010-instance-setup-and-registration-mode.md#addition-changing-the-settings-2026-12-22). The change locks `instance_settings` and reads the role again there, like every change of the administrator.

**Built:** the administrator creates invitations to the instance, sees the open ones and withdraws them. At most 20 are created in 15 minutes, counted apart from the invitations to households.

### The limit of the role

An administrator who creates a reset link for somebody and removes their second factor can sign in as that person. FinTrack does not prevent it, because whoever runs the server has the database anyway. It is recorded and told:

- both actions are in the log, with the administrator as the actor;
- the person gets a notification in the app. Whoever signs in as them could mark it as read, so with SMTP a mail goes to the person as well;
- the guide for self-hosters says so.

All of this is **built**. The notification is made in the transaction of the action ([ADR 0026](0026-notifications-in-the-app.md)); the mail is sent after the commit, to the stored address and in the language of the person. It says what happened, when, and whom to talk to, without a link and without the name of the administrator. A mail that fails is logged and changes nothing: without SMTP the notification is all there is.

An account without a password gets no link (`409 USER_HAS_NO_PASSWORD`): the link would give it a first password ([ADR 0024](0024-mfa-for-local-sign-in.md)).

### The log

**Built.** The source is `audit_event`, which is kept for 180 days; what is older is not shown, even before it is deleted. Nothing more is recorded for the log, and reading it is not recorded.

- One list in the API (`logged-actions.ts`) has the actions that are shown. Everything else stays hidden, above all what tells who shares a household or uses which area. A test fails for a new action that nobody decided about.
- An action that is recorded in more cases than its label says has a condition: a wrong code but not a wrong password, a reset link of the administrator or the command line but not one that somebody asked for by mail, a sign-out by the administrator but not a session that people end themselves.
- An entry has the time, the action, the account it is about, who did it, the client address, and for the sign-up settings what changed. No device, no user agent, no reason of a failed sign-in, and nothing else of `meta`. A deleted account appears without a name.
- In the app the log is read online only and never kept on the device, like everything of the administration. The filters are neither stored nor in the address, because they can name a person.
- The log can be filtered by the group of the action and by person, who did it or whom it is about. The filters only narrow the list: a person brings no hidden event with them.
- Pages go on from the last entry (cursor), because new entries would move numbered pages. The cursor holds the time and the id of that entry, nothing else, and is not signed: with a made-up one the administrator only starts at another place of the same log.
- Failed proofs of the administrator (`admin.proof.failed`) and exceeded limits are recorded but not shown, because the design has no label for them.

### The status

**Built** (`GET /api/admin/status`, `GET /api/admin/overview`, `POST /api/admin/test-mail`; in the app [S34](../reference/screens/S34-status.md))

- Values that come from environment variables are only shown, never changed ([ADR 0018](0018-configuration-from-the-environment.md)). That includes `AUTH_LOCAL_MFA`. Secrets are never shown, not even shortened or as “set”, and `SMTP_USER` is not shown either. The answer is written out field by field and never copies a part of the configuration; a test starts FinTrack with telling secrets and looks for them.
- The check of the client address ([ADR 0020](0020-client-address-and-rate-limits.md#the-check-in-the-administration)) compares it with the gateway of the container's own network, because a self-hoster can change that network. If it cannot find the gateway, it says nothing.
- The time of the last run of the savings rates without a failure ([ADR 0025](0025-savings-rates-run-in-the-api-process.md)).
- The start page gets its numbers and notes in one request. There is no update check and no field for it.
- The test mail goes only to the administrator's own stored address, with a fixed text without a link, at most 5 per hour; a failed one counts. The role is read again before it is sent. `admin.mail.tested` is recorded only after the mail server accepted it, without the address. A failure is not told in detail: the cause is in the log of the API.

### Not in version 1

- An update check: it would ask a server outside of the instance.
- Signing in with an identity provider, and a role that comes from one.
- Switching the policy for the second factor in the app.

### Consequences

- Good: the database guarantees exactly one administrator; no code path has to remember it.
- Good: a transfer or `make-admin` works on the next request, without ending the sessions of the new administrator.
- Good: later endpoints get the guard, the header and the proof from one place each.
- Bad: one person is a single point of failure. `make-admin` is the way out and needs access to the server.
- Bad: every request to `/api/admin` and `GET /api/auth/me` runs one more query, on a table with one row.
- Bad: an instance where somebody removed the mark in the database cannot be updated before a person is chosen. The migration stops and says how.

## More information

- Amends [ADR 0010](0010-instance-setup-and-registration-mode.md) and [ADR 0012](0012-passwords-and-sessions.md).
- Data model: [`instance_settings`](../reference/data-model.md#instance_settings); API: [CLI](../reference/api.md#cli)
- Guide: [The administrator is gone](../how-to/self-hosting/administrator-is-gone.md)
- Risk: [arc42 §11](../architecture/11-risks.md)
