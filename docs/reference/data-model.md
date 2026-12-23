# Data model

Imported on 2026-12-08 from the groundwork data model of 30 Nov 2026 (derived from the React prototype “FinTrack – Referenz v1”) and corrected with the review of 7 Dec 2026 and ADRs 0001–0017. It describes the whole plan, and migrations follow it; which tables exist already is decided by `apps/api/src/database/migrations`.

**Diagram:** [`docs/diagrams/erm.d2`](../diagrams/erm.d2), rendered to [`erm.svg`](../diagrams/erm.svg) with `pnpm docs:diagrams`. If this document and `erm.d2` disagree, fix both in the same change.

![Entity relationship model](../diagrams/erm.svg)

## Rules

- **PostgreSQL 15 or newer** (the Compose stack pins a newer version), access via TypeORM, schema changes only through migrations (never `synchronize`). Constraint and index names are explicit. Version 15 is the minimum because optional composite foreign keys use `ON DELETE SET NULL (column)`.
- **No SQL keywords as names.** Criterion: a table or column name must not be a reserved or non-reserved keyword in the SQL standard or in PostgreSQL ([PostgreSQL appendix C](https://www.postgresql.org/docs/current/sql-keywords-appendix.html)). Exceptions, kept on purpose: `id`, `name`, `type`, `role`, `action`, `source` and `target` – non-reserved in both, accepted by PostgreSQL without quoting and clearer than any replacement. Renamed against the groundwork: see [Renamed names](#renamed-names).
- Money as integer cents: column type `bigint`, names end in `_cents` (`Cents` in the API). TypeORM returns `bigint` as a string; every money column uses a column transformer that converts it to `number` and throws unless `Number.isSafeInteger` holds (writing checks the same).
- **Every business table carries `household_id`** (the tenant, indexed). Parent tables have a unique key `(household_id, id)`; children reference it with **composite foreign keys** `(household_id, parent_id) → parent(household_id, id)`, so the database rejects references across households ([ADR 0011](../adr/0011-household-permissions-and-isolation.md)). Composite keys use `MATCH SIMPLE`: an optional reference (`NULL`) is not checked. Optional composite references clear only their own column when the parent goes: `ON DELETE SET NULL (rate_id)`, `ON DELETE SET NULL (account_id)` – never `household_id`.
- IDs of records that users create are UUID v7, generated on the device; the server checks version, time window and that the id is new ([ADR 0017](../adr/0017-api-conventions.md)). Server-created rows (sessions, tokens, audit events) get server-generated UUID v7.
- Timestamps as `timestamptz`; plain dates (booking date, due date) as `date`.
- **Undo by soft delete** for leaf records (bookings, usages): deleting sets `deleted_at`; every read, sum and uniqueness rule ignores such rows (partial indexes `WHERE deleted_at IS NULL`). "Undo" in the toast calls `POST …/restore`, which clears `deleted_at` within the undo window (10 minutes after the delete, same authorisation as the delete). Restore is not bound by the ±24 h rule for client-generated ids. The job `cleanup.deleted` purges rows whose `deleted_at` is older than 24 hours. Everything else is a hard delete without undo.
- User references that must survive account deletion (`created_by`, `owner_id`, `uploaded_by`, `person.user_id`, `exemption_share.shared_by`) are `ON DELETE SET NULL` and shown as “Deleted user”. Everything that belongs to the user alone (sessions, tokens, preferences, notifications, memberships, push subscriptions) is `ON DELETE CASCADE`.
- Children of a household are `ON DELETE CASCADE` from `household`.

## Renamed names

| Groundwork                                                        | New                                                    | Reason                                                             |
| ----------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------ |
| `user`                                                            | `app_user`                                             | reserved word in PostgreSQL                                        |
| `session`                                                         | `user_session`                                         | SQL keyword; clearer next to the anonymous pre-session             |
| `transaction`                                                     | `booking`                                              | SQL keyword; API resource `bookings` (UI text stays “Transaction”) |
| `transaction.date`                                                | `booking.booking_date`                                 | `DATE` is a type name and SQL keyword                              |
| `rate.start`                                                      | `rate.start_date`                                      | SQL keyword                                                        |
| `rate.end`                                                        | `rate.end_rule`                                        | reserved word in PostgreSQL                                        |
| `rate.executed`                                                   | `rate.executed_count`                                  | clarity                                                            |
| `rate.last_run`                                                   | `rate.last_run_on`                                     | clarity (a date)                                                   |
| `exemption_year.year`                                             | `exemption_year.tax_year`                              | `YEAR` is an SQL keyword                                           |
| `exemption_usage.date`                                            | `exemption_usage.usage_date`                           | `DATE` is a type name and SQL keyword                              |
| `goal.repeat`                                                     | `goal.repeat_rule`                                     | clarity: a rule object, like `rate.end_rule`                       |
| `goal.cycle`, `goal_cycle.cycle`, `booking.cycle`                 | `cycle_no`                                             | `CYCLE` is reserved in the SQL standard                            |
| `audit_event.at`                                                  | `audit_event.occurred_at`                              | `AT` is reserved in the SQL standard                               |
| `user_preferences.language`                                       | `user_preferences.language_code`                       | `LANGUAGE` is reserved in the SQL standard (API field `language`)  |
| `invite`                                                          | `household_invitation`                                 | distinguishes it from the new `app_invitation`                     |
| `invite.status`                                                   | derived from `accepted_at`, `revoked_at`, `expires_at` | the stored status could disagree with the timestamps               |
| `account.bank_id`, `exemption_order.bank_id`, `bank_logo.bank_id` | `bank_key`                                             | it is a catalogue key (`sparkasse`, `ing`), not a UUID             |
| `household.name` `text`                                           | `text null` with a check                               | untouched private household renders a translated name              |

## Overview

```
instance_settings     app_invitation ─> app_user
app_user ─┬─< household_member >── household ─┬─< account ─< goal ─┬─< booking
          ├─ user_preferences                 │                    ├─< rate
          ├─< user_session                    │                    └─< goal_cycle
          ├─ user_totp                        ├─< household_invitation
          ├─< user_recovery_code              ├─< bank_logo
          ├─< password_reset_token            │
          ├─< notification                    │
          ├─< push_subscription               ├─< person ─< exemption_holder ─< exemption_year ─< exemption_order ─< exemption_usage
          └─< audit_event                     │                   │               └─< exemption_year_person
                                              └─< exemption_share >┘   (shares a holder into another household)
exemption_allowance (reference data, looked up by tax year)
job_run (when a job last went well)
```

## Instance

### instance_settings

One row (`id = 1`, `CHECK (id = 1)`).

| Column                  | Type                 | Note                                                                                                                                                                                                                                 |
| ----------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| id                      | smallint PK          | always 1                                                                                                                                                                                                                             |
| registration_mode       | text                 | `open` / `invite` / `closed`; created from `REGISTRATION_MODE` (default `invite`) on the first start ([ADR 0010](../adr/0010-instance-setup-and-registration-mode.md))                                                               |
| setup_completed_at      | timestamptz null     | set by `POST /api/setup`; while null and no user exists, setup is open; once set, it never opens again, also without any user                                                                                                        |
| household_invite_signup | boolean              | whether a household invitation may create a new account in `invite` and `closed` mode; created from `HOUSEHOLD_INVITE_SIGNUP` (default `false`) on the first start ([ADR 0010](../adr/0010-instance-setup-and-registration-mode.md)) |
| updated_at              | timestamptz          |                                                                                                                                                                                                                                      |
| updated_by              | uuid null → app_user | `ON DELETE SET NULL`                                                                                                                                                                                                                 |
| admin_user_id           | uuid null → app_user | the one administrator ([ADR 0030](../adr/0030-instance-administration.md)), written by `POST /api/setup`, `POST /api/admin/transfer` and `make-admin`. No delete action: the administrator cannot be deleted                         |

The administrator changes `registration_mode` and `household_invite_signup` with `PATCH /api/admin/registration`, which sets `updated_at` and `updated_by`. A sign-up reads both again under the lock of this row.

Constraint `ck_instance_settings_setup_has_admin`: `setup_completed_at` is null or `admin_user_id` is not. So a FinTrack that is set up always has exactly one administrator.

Migration `SingleAdministrator1797360000000` replaces `app_user.is_instance_admin`: the oldest user with the flag (`created_at`, `id`) becomes the administrator. If users exist or the setup is completed and nobody has the flag, it stops with a message and changes nothing ([guide](../how-to/self-hosting/administrator-is-gone.md)). Reverting it gives the flag back to the administrator only.

### app_invitation

Invitation to create an account in `invite` mode, created by the administrator (`POST /api/admin/invitations` or the CLI).

| Column      | Type                 | Note                                                                                                                                 |
| ----------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| id          | uuid PK              |                                                                                                                                      |
| email       | citext null          | null for an invitation by link                                                                                                       |
| note        | text null            | for the administrator, to recognise the invitation (B35); 1 to 60 characters. Personal data: never in a log, the link or the preview |
| token_hash  | bytea unique         | SHA-256 of the token ([ADR 0012](../adr/0012-passwords-and-sessions.md))                                                             |
| created_by  | uuid null → app_user | `ON DELETE SET NULL`                                                                                                                 |
| created_at  | timestamptz          |                                                                                                                                      |
| expires_at  | timestamptz          | 7 days                                                                                                                               |
| accepted_by | uuid null → app_user | `ON DELETE SET NULL`                                                                                                                 |
| accepted_at | timestamptz null     |                                                                                                                                      |
| revoked_at  | timestamptz null     |                                                                                                                                      |

Status is derived: revoked → accepted → expired → pending.

Constraints (migration `InvitationsAndResetTokens1796900000000`): `token_hash` is exactly 32 bytes; `email` is null or not blank; `expires_at > created_at`. Migration `AppInvitationNote1797390000000`: `note` is null or has 1 to 60 characters; reverting it deletes the notes. The token is 256 random bits (base64url, 43 characters), carried in the link `APP_URL/invitation#token=…`. Accepting during sign-up sets `accepted_by` and `accepted_at` in the sign-up transaction with a conditional update (`… WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now`): of two concurrent requests the second waits for the first row lock and then updates nothing, so a token can be used only once. Withdrawing sets `revoked_at` with the same condition. Address and note go with the row 30 days after the invitation ended ([retention](#household_invitation)).

## Identity and sessions

### app_user

| Column              | Type               | Note                                                                                                                                                                                                                            |
| ------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id                  | uuid PK            |                                                                                                                                                                                                                                 |
| name                | text               | display name, not a login                                                                                                                                                                                                       |
| username            | citext null unique | 3–20 characters, a–z, 0–9, dot, underscore; display only, never a login (open question: drop for v1)                                                                                                                            |
| email               | citext unique      | the only sign-in identifier; stored normalised (trimmed, Unicode NFC)                                                                                                                                                           |
| email_verified_at   | timestamptz null   | set once (if still null) when a mailed link proves the address: a reset link requested by mail (`self`) is used, or an e-mail household invitation is accepted by this account; never by admin or CLI links or link invitations |
| password_hash       | text null          | Argon2id encoded hash (parameters and salt inside); null for an account without a password ([ADR 0024](../adr/0024-mfa-for-local-sign-in.md)), which nothing creates yet                                                        |
| password_pepper_id  | smallint null      | which pepper produced the hash; rehash on sign-in when it is not the current one                                                                                                                                                |
| password_changed_at | timestamptz null   | null together with the two columns above (`ck_app_user_password_complete`)                                                                                                                                                      |
| photo               | bytea null         | re-encoded PNG/WebP, at most 2 MB before re-encoding                                                                                                                                                                            |
| created_at          | timestamptz        |                                                                                                                                                                                                                                 |
| deactivated_at      | timestamptz null   | since when the administrator keeps the account from being used ([ADR 0030](../adr/0030-instance-administration.md)); null for an active one                                                                                     |
| last_sign_in_at     | timestamptz null   | the last completed sign-in, sign-up or setup, after the second factor; not a pending sign-in and not a session that is only replaced                                                                                            |

Migration `UserAdministration1797370000000` adds the last two columns and fills `last_sign_in_at` from the newest `auth.signIn.succeeded` of each user that `audit_event` still has. Reverting it drops both, so a deactivated account can sign in again.

### user_session

Server-side sessions ([ADR 0012](../adr/0012-passwords-and-sessions.md)). A row with `user_id = null` is an **anonymous pre-session** that carries the CSRF token for sign-in, sign-up, setup and reset forms; it expires after 2 hours. A pre-session with `pending_user_id` is a **pending sign-in** ([ADR 0024](../adr/0024-mfa-for-local-sign-in.md)): the password was right, the second factor is missing. It expires after 10 minutes and is not signed in: `user_id` stays null, and only the endpoints below `/api/auth/mfa` read it.

| Column              | Type                 | Note                                                                                                                                                                                                     |
| ------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id                  | uuid PK              | internal; never sent to the client                                                                                                                                                                       |
| public_id           | uuid unique          | random UUID (v4), the only id the client sees: `GET/DELETE /api/me/sessions/:publicId`                                                                                                                   |
| user_id             | uuid null → app_user | `ON DELETE CASCADE`; null for a pre-session                                                                                                                                                              |
| pending_user_id     | uuid null → app_user | `ON DELETE CASCADE`; whose sign-in is pending; never set together with `user_id`                                                                                                                         |
| pending_purpose     | text null            | `verify` (enter a code) or `enrol` (set up the second factor); set exactly with `pending_user_id`                                                                                                        |
| pending_attempts    | smallint             | codes tried with this pending sign-in, at most 5                                                                                                                                                         |
| auth_method         | text null            | how the user signed in: `password`; set exactly with `user_id`                                                                                                                                           |
| mfa_verified_at     | timestamptz null     | when the second factor was checked for this session; null after turning it off. While `AUTH_LOCAL_MFA=required`, a `password` session without it is not valid                                            |
| token_hash          | bytea unique         | SHA-256 of the 256-bit cookie value                                                                                                                                                                      |
| csrf_token_hash     | bytea                | SHA-256 of the synchronizer token (derived from the session token, ADR 0012)                                                                                                                             |
| created_at          | timestamptz          |                                                                                                                                                                                                          |
| last_seen_at        | timestamptz          | updated at most once a minute                                                                                                                                                                            |
| idle_expires_at     | timestamptz          | `last_seen_at` + 14 days                                                                                                                                                                                 |
| absolute_expires_at | timestamptz          | `created_at` + 30 days                                                                                                                                                                                   |
| reauthenticated_at  | timestamptz null     | last password confirmation (sign-in, setup, sign-up, password change), for sensitive actions; null for pre-sessions                                                                                      |
| user_agent          | text null            | `User-Agent` at the start of a signed-in session for the session list: control and format characters removed, whitespace collapsed, at most 200 code points; null for pre-sessions or when none was sent |

Indexes: (`user_id`), and (`pending_user_id`) where it is set. A changed password ends every other session and every pending sign-in of the user.

### user_totp

The authenticator of a user ([ADR 0024](../adr/0024-mfa-for-local-sign-in.md)), at most one row per user. It is a second factor only once `confirmed_at` is set.

| Column                                                            | Type                                   | Note                                                                                                                           |
| ----------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| user_id                                                           | uuid PK → app_user                     | `ON DELETE CASCADE`                                                                                                            |
| secret                                                            | bytea                                  | 48 bytes: nonce, encrypted 160-bit secret and tag (AES-256-GCM; key derived from the pepper; bound to the user and the column) |
| secret_pepper_id                                                  | smallint                               | which pepper the key comes from; encrypted again with the current one at the next right code                                   |
| created_at                                                        | timestamptz                            | start of the set-up                                                                                                            |
| confirmed_at                                                      | timestamptz null                       | first right code; null while the set-up is not finished                                                                        |
| last_step                                                         | integer null                           | the last 30-second step used: a code of this or an older step is refused; set exactly with `confirmed_at`                      |
| replacement_secret, replacement_pepper_id, replacement_created_at | bytea, smallint, timestamptz, all null | a new authenticator that takes over with its first right code; all three or none, and only for a confirmed row                 |

Set-ups and replacements that nobody confirms within an hour are deleted by `cleanup.security`.

### user_recovery_code

`id` (uuid PK), `user_id` (→ `app_user`, `ON DELETE CASCADE`), `code_hash` (bytea, SHA-256 of the 80-bit code; unique per user), `created_at`, `used_at` (null = unused). Ten rows per user; new codes replace all of them. A code is used up with a conditional update (`… WHERE used_at IS NULL`), so it works once even for simultaneous requests.

### password_reset_token

| Column     | Type                 | Note                                                                            |
| ---------- | -------------------- | ------------------------------------------------------------------------------- |
| id         | uuid PK              |                                                                                 |
| user_id    | uuid → app_user      | `ON DELETE CASCADE`                                                             |
| token_hash | bytea unique         | SHA-256                                                                         |
| origin     | text                 | `self` (mail) / `admin` / `cli` ([ADR 0001](../adr/0001-optional-smtp-mail.md)) |
| created_by | uuid null → app_user | the admin for `admin`; `ON DELETE SET NULL`                                     |
| created_at | timestamptz          |                                                                                 |
| expires_at | timestamptz          | 30 minutes (`self`), 24 hours (`admin`, `cli`)                                  |
| used_at    | timestamptz null     | single use; a new token invalidates older unused ones of its class              |

Constraints: `token_hash` is exactly 32 bytes (SHA-256 of 256 random bits); `origin` is `self`, `admin` or `cli`; `expires_at > created_at`; the partial unique index `uq_password_reset_token_user_id_class_unused` on (`user_id`, `origin = 'self'`) `WHERE used_at IS NULL` allows **one unused token per user and origin class**: one requested by mail (`self`) and one issued by the admin or the CLI (`admin`, `cli`). Creating a token deletes the user's older unused token of the same class in the same transaction, so that older link stops working; a mailed request never replaces an issued link. A password change or a reset with either link deletes all unused tokens of the user. A reset sets `used_at` with a conditional update (`… WHERE used_at IS NULL AND expires_at > now`) inside the reset transaction, so a token works once even under concurrent requests. Expired tokens are deleted by `cleanup.security`.

### user_preferences

One row per user (`user_id` PK → `app_user`, `ON DELETE CASCADE`). JSON columns are validated by a schema in `packages/shared`.

| Column              | Type                  | Content                                                                                                                                                                                         |
| ------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| active_household_id | uuid null → household | `ON DELETE SET NULL`; reset when the user leaves or is removed; never used for authorisation                                                                                                    |
| theme               | text                  | `system` (default) / `light` / `dark` ([ADR 0003](../adr/0003-theme-and-accent-as-account-setting.md))                                                                                          |
| accent              | text                  | `petrol` (default) / `blue` / `violet` / `berry` (Pane accents)                                                                                                                                 |
| palette             | text                  | `standard` (default) / `soft` (softer chart colours); Pane's `PnPalette` names                                                                                                                  |
| language_code       | text null             | `de` / `en`; null until chosen (the device language applies); set on sign-up from the language used before                                                                                      |
| notifications       | jsonb                 | `rateReminder {on, lead}`, `rateExecuted`, `goalDue {on, lead}`, `goalReached`, `exemption80`, `householdActivity`, `accountAttention`, `lockScreen` (`full` / `noAmounts` default / `minimal`) |
| page_views          | jsonb                 | by household id and page (`home`, `account`, `exemption`): `{ <section>: true / false }`, only what the user chose                                                                              |
| page_layouts        | jsonb                 | per household and page: order of the sections                                                                                                                                                   |
| updated_at          | timestamptz           |                                                                                                                                                                                                 |

`PATCH /api/me/preferences` merges `page_views` per household, page and section under a lock of the row (`page_layouts` will follow per household and page). Reading fills the other sections with `DEFAULT_PAGE_VIEWS` in `packages/shared` and drops keys it does not know; `pageViews()` does both. Ending a membership does not touch the column: reading looks up only the households the user is a member of, and the next change of a view removes the entries of all others. `notifications` stores only the keys a user chose and is merged per key; reading fills the others with the defaults of `DEFAULT_NOTIFICATION_PREFERENCES` in `packages/shared` (`rateReminder {on: true, lead: 1}`, `goalDue {on: true, lead: 7}`, every switch on, `lockScreen: noAmounts`); `lead` is 1, 3 or 7 ([ADR 0026](../adr/0026-notifications-in-the-app.md)).

### notification

One row per notification and recipient ([ADR 0026](../adr/0026-notifications-in-the-app.md)).

| Column       | Type             | Note                                                                                                                                                                                                                                                                                                                                                                                |
| ------------ | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id           | uuid PK          |                                                                                                                                                                                                                                                                                                                                                                                     |
| user_id      | uuid → app_user  | recipient; `ON DELETE CASCADE`                                                                                                                                                                                                                                                                                                                                                      |
| household_id | uuid → household | `ON DELETE CASCADE`; (`household_id`, `user_id`) → `household_member` `ON DELETE CASCADE`. Null exactly for the kind `admin` (`ck_notification_household_id`)                                                                                                                                                                                                                       |
| kind         | text             | `rateReminder`, `rateExecuted`, `goalDue`, `goalReached`, `accountAttention`, `householdActivity`, `exemption80`, `admin`                                                                                                                                                                                                                                                           |
| subject_id   | uuid             | what it is about: the rate (`rate*`), the goal (`goal*`), the account (`accountAttention`), a new id per change (`householdActivity`, `admin`) or per crossing of 80 % (`exemption80`); no foreign key                                                                                                                                                                              |
| about_date   | date             | the day it is about: date of the (last) deposit, due date, day the goal was reached or the membership changed (in the household; for `exemption80` in Europe/Berlin), day “Check balance” became due (always in Europe/Berlin, so that a change of the time zone does not repeat it)                                                                                                |
| params       | jsonb            | values for the text as they were when it was made: `goalName`, `accountName`, `amountCents`, `missingCents`, `date`; `count` and `totalCents` when one run booked several deposits of a rate; `change`, `memberName`, `role`, `canEdit` for `householdActivity`; `taxYear`, `bankKey` or `bankName`, `personNames`, `percent` (rounded down) for `exemption80`; `event` for `admin` |
| target       | jsonb            | where a tap leads: `{ "goalId": "…" }`, `{ "accountId": "…" }`, for `householdActivity` the household page (S13) with `{ "memberId": "…" }` (`{}` once that member's account is deleted), for `exemption80` the order (S10) with `{ "orderId": "…" }`                                                                                                                               |
| created_at   | timestamptz      |                                                                                                                                                                                                                                                                                                                                                                                     |
| read_at      | timestamptz null | the first time it was marked as read                                                                                                                                                                                                                                                                                                                                                |

Unique (`user_id`, `kind`, `subject_id`, `about_date`) is the dedupe key: notifications are written with `ON CONFLICT DO NOTHING`, so a second run or a second process makes nothing twice. A `householdActivity` is made once, in the transaction of the change, with a new `subject_id` per change, so two changes of a member on one day are both kept; a retried request changes nothing and makes nothing. Index (`user_id`, `created_at` DESC, `id` DESC) for the list.

The client renders the text in the reader's current language from `notification.<kind>.title` / `.body`. Web Push needs the text at send time: the server renders it in `user_preferences.language_code` (fallback `en`). Retention: the newest 80 per user, pruned in the transaction that adds notifications; the prune skips rows other transactions hold (`FOR UPDATE SKIP LOCKED`), which go with the next notification. Deleting a goal, an account or an exemption order deletes the notifications about it (for a goal also those of its rates) in the same transaction. **Recipients** are the members who may see the area at that moment (rates: goals and rates; goals: goals; accounts: accounts; `canSeeNotification()` in `packages/shared`) and have the kind on, for reminders with a lead time of at least the days left; `goalReached` leaves out the user whose own write reached the goal. `householdActivity` goes to every member (no area needed) except the one who made the change: joining, leaving and removal to the other or remaining members, a change of role or “Can edit” also to the member it is about; a household without other members makes none. The same rule filters `GET /api/notifications`, so a notification of an area that is no longer shared is hidden, not deleted. When a membership ends (leaving, removal, dissolving, account deletion) the foreign key to `household_member` deletes the user's notifications of that household in the same statement. `exemption80` goes to the managing user, the member of the private household that holds the order (needs `exemption.read`), also when they made the change; users linked to a person of the holder get it once links exist. `admin` goes to the person whose account the administrator changed, and to both people when the role of the administrator moves (also by `make-admin`), whatever is switched off, and is seen without any right.

### push_subscription

`id` (new at each registration), `user_id` (→ `app_user`, `ON DELETE CASCADE`), `session_id` (→ `user_session`, `ON DELETE CASCADE`, unique), `endpoint` (unique, `https`, at most 2048 bytes; the API lets only known push services in), `p256dh`, `auth`, `created_at`. Optional feature ([ADR 0031](../adr/0031-web-push.md)). It ends with the session of the device; when the session is replaced (new password, new second factor) it moves to the new one. At most 10 per user. A device that its push service no longer knows is deleted. The endpoint and the keys never leave the API again.

### audit_event

| Column        | Type                 | Note                                                               |
| ------------- | -------------------- | ------------------------------------------------------------------ |
| id            | uuid PK              |                                                                    |
| occurred_at   | timestamptz          |                                                                    |
| actor_user_id | uuid null → app_user | `ON DELETE SET NULL`                                               |
| household_id  | uuid null            | no foreign key: events outlive the household                       |
| action        | text                 | e.g. `auth.signIn.failed`, `invitation.accepted`, `export.created` |
| target_type   | text null            |                                                                    |
| target_id     | uuid null            |                                                                    |
| meta          | jsonb                | no passwords, tokens, amounts, notes or e-mail addresses           |

Actions so far: `admin.mail.tested` (actor the administrator, no target; `meta.ip`; only once the mail server accepted the test mail, never the address), `admin.registration.updated` (actor the administrator, no target; `meta.ip` and for each changed field, `meta.registrationMode` or `meta.householdInviteSignup`, an object with `from` and `to`), `admin.user.deactivated` (actor the administrator, target `app_user`, `meta.ip`, `meta.endedSessions`) and `admin.user.activated` (the same without `meta.endedSessions`), each only if something changed, `admin.proof.failed` (a wrong password or code of the administrator; no actor; target the `app_user` it was about; `meta.ip`, `meta.reason` as for `auth.account.deletionFailed`, `meta.action` `passwordResetLink` / `mfaReset` / `deletion` / `transfer`), `admin.role.transferred` (target the new administrator; in the app actor the previous one, `meta.origin` `admin`, `meta.ip`; `make-admin` in the CLI without an actor, `meta.origin` `cli`, `meta.endedSessions`, `meta.previousAdminId`, and `meta.activated` if the account was deactivated until then), `setup.completed`, `auth.signIn.succeeded` and `auth.signOut` (actor, `meta.ip`), `auth.signIn.failed` (no actor; target `app_user` when the account exists; `meta.reason` `unknown_account` / `wrong_password` / `unknown_pepper` / `no_password` / `deactivated` and `meta.ip`, never the address typed), `auth.password.rehashed` (`meta.reason` `pepper` / `parameters`), `rateLimit.exceeded` (`meta.limiter`, `meta.ip`; once per window and key), `auth.signUp` (actor, target `app_invitation` when one was used, `meta.ip`, `meta.via` `open` / `appInvitation`), `invitation.app.created` (no actor from the CLI; target `app_invitation`; `meta.origin` `cli` / `admin`, `meta.boundToEmail`; from the administrator with the actor and `meta.ip`; never the address or the note), `invitation.app.revoked` (actor the administrator, target `app_invitation`, `meta.ip`), `auth.password.resetRequested` (no actor; target `app_user` when the account exists; `meta.ip`, `meta.accountFound`, `meta.refused` `no_password` for an account without a password and `deactivated` for a deactivated one, never the address typed), `auth.password.resetLinkCreated` (target `app_user`, `meta.origin`; from the administrator with the actor and `meta.ip`), `auth.password.reset` (actor and target the user; `meta.ip`, `meta.origin`, `meta.endedSessions`), `auth.password.changed` (`meta.ip`, `meta.endedSessions`), `auth.password.changeFailed` (wrong current password, `meta.ip`), `auth.session.ended` (target `user_session`, `meta.ip`, `meta.current`; if the administrator signs somebody out, target `app_user`, `meta.ip`, `meta.endedSessions`) and `auth.session.endedOthers` (`meta.ip`, `meta.endedSessions`), `exemption.shared` and `exemption.unshared` (actor; `household_id` the household that sees or no longer sees the data; target `exemption_holder`; only if something changed; `exemption.unshared` with `meta.reason` `memberLeft` / `memberRemoved` if the share ended with the membership, none if it went with the account, the household or the holder), `auth.account.deleted` (actor the administrator who deleted somebody else's account, otherwise none, because the user is gone; target the former `app_user`; `meta.ip`, `meta.endedSessions`) and `auth.account.deletionFailed` (no actor; target `app_user`; `meta.ip`, `meta.reason` `wrong_password` / `wrong_code` / `unreadable_secret`). Second factor, all with the user as target: `auth.signIn.mfaRequired` (the password was right, a pending sign-in started; no actor; `meta.purpose` `verify` / `enrol`), `auth.mfa.enrolled` and `auth.mfa.authenticatorReplaced` (`meta.endedSessions`), `auth.mfa.recoveryCodeUsed` (`meta.recoveryCodesLeft`), `auth.mfa.recoveryCodesRegenerated`, `auth.mfa.turnedOff`, `auth.mfa.failed` (no actor; `meta.reason` `wrong_password` / `wrong_code` / `unreadable_secret`, `meta.step` `signIn` / `enrolment` / `recoveryCodes` / `turnOff` / `replacement`), each with `meta.ip`, and `auth.mfa.reset` (`meta.origin` `cli` without an actor, or `admin` with the administrator as actor and `meta.ip`; `meta.endedSessions`). Never a code or a secret. Households (with `household_id`): `household.created`, `household.updated` (`meta.renamed` and the switches changed, with their new values), `household.dissolved` (`meta.memberCount`), all with target `household`; `household.member.updated` (`meta.role`, `meta.canEdit` as sent), `household.member.left` (`meta.householdDeleted`) and `household.member.removed`, with target `app_user`; if the deletion of an account ends a membership or makes someone else admin, the first two have no actor and `meta.reason` `accountDeleted`, and a member who becomes admin because an account was deactivated or activated has `accountDeactivated` or `accountActivated`, also without an actor; `invitation.household.created` (`meta.via`, `meta.canEdit`), `.renewed`, `.revoked` (`meta.reason` `memberLeft` / `memberRemoved` / `memberDemoted` / `accountDeleted` / `accountDeactivated` if it ended because the sender no longer looks after the household; no actor for `accountDeleted`, the administrator of the instance for `accountDeactivated`), `.accepted` (`meta.via`) and `.mailFailed` (the invitation mail could not be sent and the creation or renewal was undone; `meta.renewal`, `meta.reverted` false if the invitation had changed meanwhile and was left as it is), with target `household_invitation`. `auth.signUp` has `meta.via` `householdInvitation` with target `household_invitation` and the household when one was used. Exports: `bookings.exported` (actor, household, target `household`; `meta.format` `csv` / `pdf`, `meta.rows`; never the filter or the content). Ids are UUID v7.

The administrator sees some of them in the log (`GET /api/admin/audit-events`, [ADR 0030](../adr/0030-instance-administration.md#the-log)):

| Group            | Actions                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `signIn`         | `auth.signIn.succeeded`                                                                                                                                                                                                                                                                                                                                                                     |
| `failed`         | `auth.signIn.failed`; `auth.mfa.failed` only with `meta.reason` `wrong_code`                                                                                                                                                                                                                                                                                                                |
| `signUp`         | `auth.signUp`, `setup.completed`                                                                                                                                                                                                                                                                                                                                                            |
| `administration` | `auth.account.deleted`, `admin.user.deactivated`, `admin.user.activated`, `auth.password.resetLinkCreated` only with `meta.origin` `admin` or `cli`, `auth.mfa.reset`, `auth.session.ended` only with the target `app_user`, `admin.registration.updated`, `invitation.app.created`, `invitation.app.revoked`, `admin.role.transferred`, and `admin.mail.tested`, which nothing records yet |

Of `meta` it shows only `ip`, `origin` and the changes of the sign-up settings.

Retention: 180 days (they hold client addresses); older events are deleted by `cleanup.security`.

### rate_limit_counter

`key_hash` (bytea, SHA-256 of `<limiter name> NUL <subject>`; the subject is the client address (IPv6: its /64 prefix), the normalised, lower-cased e-mail address, the user id, or an account and an address together), `window_start` (timestamptz, a multiple of the window length), `hits` (int); PK (`key_hash`, `window_start`). Fixed windows, one upsert per limit and request; the limits are listed in the [API reference](api.md#rate-limits). Windows older than the longest limit (24 hours) are deleted by `cleanup.security`. `GET /api/health` has no counter ([ADR 0015](../adr/0015-public-health-endpoint.md)).

### job_run

`job` (text PK, the name of a [background job](#background-jobs-pg-boss)), `succeeded_at` (timestamptz): the end of its last run without a failure. One row per job, written over by every good run; so far only `rates.run`. It says that up to then everything that was due is booked: with households in several time zones there are several runs a day, and after a failure in one of them no other run writes it until that one went well. A run in which a rate failed, or that another process kept from running, leaves it as it is; a run with nothing to book is a good one. The administrator sees it in the status (S34). Migration `JobRun1797400000000`; reverting it drops only these times.

## Households

### household

| Column                                                    | Type                 | Note                                                                                                                                                                |
| --------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id                                                        | uuid PK              |                                                                                                                                                                     |
| name                                                      | text null            | at most 30 characters; `CHECK (is_private OR name IS NOT NULL)`; null = the untouched private household, rendered as `household.privateName` (“Privat” / “Private”) |
| is_private                                                | boolean              | exactly one private household per user, created on sign-up, cannot be shared or deleted                                                                             |
| share_goals, share_rates, share_balances, share_exemption | boolean              | sharing switches; always true in the private household. `share_exemption` in a shared household shows the exemption data members shared into it (`exemption_share`) |
| time_zone                                                 | text                 | IANA name of 1 to 64 characters, `Europe/Berlin` by default ([ADR 0032](../adr/0032-time-zone-per-household.md)), see below                                         |
| created_by                                                | uuid null → app_user | `ON DELETE SET NULL`                                                                                                                                                |
| created_at                                                | timestamptz          |                                                                                                                                                                     |

`time_zone` decides which day is today in the household and when its daily run comes. The API checks the name; one that it does not know counts as `Europe/Berlin`. Migration `HouseholdTimeZone1797450000000`; reverting it drops the choice and changes no booking.

### household_member

PK (`household_id`, `user_id`); `household_id` → `household` (`ON DELETE CASCADE`), `user_id` → `app_user` (`ON DELETE CASCADE`); `role` (`admin` | `member`), `can_edit` boolean, `joined_at`. Every shared household has at least one `admin`, and an active one while any member is active (checked in the service, in a transaction that holds the lock of the household row; answer `409 LAST_ADMIN`). If the only active admin is deleted or deactivated, the admin role passes to the longest-standing active member (`joined_at`, then `user_id`); `can_edit` stays, and a deactivated admin keeps the role. A member whose account is activated becomes an admin if no active one is there ([ADR 0011](../adr/0011-household-permissions-and-isolation.md)). The last member's departure deletes the household. See [account deletion](#account-deletion).

### household_invitation

| Column       | Type                 | Note                                                                                                                                                                        |
| ------------ | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id           | uuid PK              |                                                                                                                                                                             |
| household_id | uuid → household     | never a private household                                                                                                                                                   |
| email        | citext null          | set for an invitation by e-mail and bound: only the account with this address (case-insensitive after normalisation) can accept; null for an invitation by link (not bound) |
| via          | text                 | `email` / `link`                                                                                                                                                            |
| token_hash   | bytea unique         | SHA-256; the link is shown once after creation                                                                                                                              |
| can_edit     | boolean              | permission granted on acceptance                                                                                                                                            |
| created_by   | uuid null → app_user | `ON DELETE SET NULL`                                                                                                                                                        |
| created_at   | timestamptz          |                                                                                                                                                                             |
| expires_at   | timestamptz          | 7 days; “Send again” / “Renew link” creates a new token and resets it                                                                                                       |
| accepted_by  | uuid null → app_user | `ON DELETE SET NULL`                                                                                                                                                        |
| accepted_at  | timestamptz null     |                                                                                                                                                                             |
| revoked_at   | timestamptz null     |                                                                                                                                                                             |

Status is derived: `revoked` (revoked_at) → `accepted` (accepted_at) → `expired` (expires_at < now) → `pending`.

Retention: an invitation is finished once it is accepted, revoked or expired; it ended at the first of these times. `cleanup.security` deletes it 30 days later, `app_invitation` alike, because both hold the address an invitation was bound to. Until then S13 still shows that it expired and it can be renewed.

Constraints (migration `HouseholdInvitations1797000000000`): `token_hash` is exactly 32 bytes and unique; `via` is `email` or `link`, and `email` is set exactly for `via = email` and never blank; `expires_at > created_at`; index (`household_id`, `created_at`) for the list. "Never a private household" is checked by the policy and the service (a lookup of a token joins `household` and skips private ones). Accepting – by a signed-in user or during sign-up – locks the household row, then sets `accepted_by` and `accepted_at` with a conditional update (as for `app_invitation`), so a token is used once. Renewing replaces `token_hash` and `expires_at`, sets `created_by` to the admin who renewed (they hold the new link) and keeps `created_at`. Invitations by e-mail need SMTP ([ADR 0001](../adr/0001-optional-smtp-mail.md)); their link is only mailed.

### bank_logo

Own logos of a household, one per bank ([ADR 0029](../adr/0029-uploaded-images.md)): PK (`household_id`, `bank_key`), `image` (bytea, the PNG of 128 × 128 pixels the API has drawn, never the uploaded file), `version` (uuid, random, new with every upload; the `ETag` of the image), `uploaded_by` (uuid null → `app_user`, `ON DELETE SET NULL`), `uploaded_at`. A row exists only while the household has its own logo. A bank entered as a name (`bank_name`) has none. Bundled logos are not part of the repository; see [S17](screens/S17-banks-and-logos.md).

Constraints (migration `BankLogos1797350000000`): `household_id` → household, `ON DELETE CASCADE`; `bank_key` is not blank (the API checks it against the catalogue); `image` starts with the signature of a PNG and has at most 128 KiB; index on `uploaded_by`.

## Saving

### account

| Column               | Type                 | Note                                                                                                                              |
| -------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| id                   | uuid PK              | from the device (UUID v7); unique (`household_id`, `id`)                                                                          |
| household_id         | uuid → household     |                                                                                                                                   |
| owner_id             | uuid null → app_user | the member who maintains it; informational, no tax meaning; `ON DELETE SET NULL`; null as soon as the membership ends (see below) |
| name                 | text                 | 1–60 characters, trimmed; unique within the household (case-insensitive)                                                          |
| type                 | text                 | `checking` / `savings` / `depot` / `cash` / `other`; prototype `giro` / `tagesgeld` / `depot` / `bargeld` map to the first four   |
| bank_key             | text null            | key from the bank catalogue (`sparkasse`, `ing`)                                                                                  |
| bank_name            | text null            | own bank, 1–60 characters; never together with `bank_key`                                                                         |
| balance_cents        | bigint               | −99,999,999,999 to 99,999,999,999 (just under €1 billion), negative for an overdrawn account                                      |
| balance_updated_at   | timestamptz          | when a user last set the balance, also to the same amount; basis for “Check balance” (older than 30 days)                         |
| attention_ignored_at | timestamptz null     | “Ignore” on the S07 banner: no “Check balance” for 30 days; null again when the balance is set                                    |
| created_by           | uuid null → app_user | `ON DELETE SET NULL`                                                                                                              |
| created_at           | timestamptz          | order of the lists, then `id`                                                                                                     |

Constraints (migration `Accounts1797260000000`): check constraints for the type, the lengths, the range of the balance and “one bank at most”; a unique index on (`household_id`, `lower(name)`); indexes on `owner_id` and `created_by`. There is no column for how an account is kept: every account is kept by hand, and online banking would need more than a flag.

- The bank catalogue is the constant `BANKS` in `packages/shared/src/banks.ts`, not a table. The API checks `bank_key` against it, so a new bank needs no migration. **A key is stored in the database and is never renamed or removed.**
- A household has at most 100 accounts (`ACCOUNTS_PER_HOUSEHOLD`), counted under the lock of the household row.
- “Check balance” is calculated, not stored: `needsBalanceCheck()` in `packages/shared` is true if both `balance_updated_at` and `attention_ignored_at` (if set) are more than 30 days ago.
- A member who leaves or is removed no longer owns accounts in the household: `owner_id` becomes null in the transaction that ends the membership. The accounts stay, and returning does not bring the ownership back ([ADR 0011](../adr/0011-household-permissions-and-isolation.md)).
- Deleting is final, without undo. An account with savings goals cannot be deleted (`409 ACCOUNT_HAS_GOALS`; `goal` references it with `no action`).

### goal (savings goal)

| Column              | Type                 | Note                                                                                                            |
| ------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------- |
| id                  | uuid PK              | from the device (UUID v7); unique (`household_id`, `id`)                                                        |
| household_id        | uuid → household     |                                                                                                                 |
| account_id          | uuid                 | the account that holds the money; FK (`household_id`, `account_id`) → account (`household_id`, `id`), no action |
| name                | text                 | 1–60 characters, trimmed; unique within the household (case-insensitive)                                        |
| icon                | text                 | icon name (`GOAL_ICONS` in `packages/shared`)                                                                   |
| target_cents        | bigint               | 1 to 99,999,999,999 (just under €1 billion)                                                                     |
| due_date            | date null            | 2000-01-01 to 2199-12-31, also in the past; null for no target date                                             |
| repeat_rule         | jsonb                | `{type: none, weekly, monthly, quarterly, halfyearly, yearly, custom; every; unit: day, week, month, year}`     |
| due_anchor          | date null            | the due date the user chose last; the next due dates are counted from it, so a month end stays one              |
| cycle_no            | int                  | current cycle, starts at 1; server-owned                                                                        |
| due_chosen_cycle_no | int                  | the cycle in which the user last chose the due date or the rhythm (1 to `cycle_no`); server-owned               |
| created_by          | uuid null → app_user | `ON DELETE SET NULL`                                                                                            |
| created_at          | timestamptz          |                                                                                                                 |

Constraints (migrations `Goals1797270000000` and `Bookings1797280000000`): check constraints for the lengths, the range of the target and of the due date, and exactly the shapes of the repeat rule; `cycle_no` ≥ 1, `due_chosen_cycle_no` between 1 and `cycle_no`, a due date only with an anchor on or before it; a unique index on (`household_id`, `lower(name)`); indexes on (`household_id`, `account_id`) and `created_by`.

- Whether a goal is reached is not stored: `savedCents >= targetCents`, `goalProgress()` in `packages/shared`.
- Creating a goal or changing its due date or rhythm to other values sets `due_anchor` to the due date and `due_chosen_cycle_no` to the current cycle. Sending the stored values again changes neither.
- Changing the rhythm to `none` keeps the completed cycles and `cycle_no`.

- The names of the icons are the constant `GOAL_ICONS` in `packages/shared/src/goal-icons.ts`. The API checks them, so a new icon needs no migration. **A name is stored in the database and is never renamed or removed.**
- `repeat_rule` is `RepeatRule` in `packages/shared`: `{ "type": "yearly" }`, or `{ "type": "custom", "every": 2, "unit": "week" }` with `every` from 1 to 999. Only `custom` has `every` and `unit`. A goal can repeat without a due date.
- A household has at most 100 savings goals (`GOALS_PER_HOUSEHOLD`), counted under the lock of the household row.
- Columns of the type `date` are read and written as text (`YYYY-MM-DD`). The database connection has its own type parser for them, because the one of the driver makes a point in time of the date, in the time zone of the process.
- Deleting is final, without undo. A dissolved household takes its goals and accounts with it in one statement.

### goal_cycle

One row per completed cycle of a repeating goal.

| Column            | Type             | Note                                                                                             |
| ----------------- | ---------------- | ------------------------------------------------------------------------------------------------ |
| goal_id           | uuid             | PK (`goal_id`, `cycle_no`); FK (`household_id`, `goal_id`) → goal, `ON DELETE CASCADE`           |
| cycle_no          | int              | the completed cycle                                                                              |
| household_id      | uuid → household |                                                                                                  |
| due_date          | date null        | the due date the goal had in this cycle                                                          |
| paid_out_cents    | bigint           | sum of the withdrawals of the cycle (> 0)                                                        |
| ended_on          | date             | booking date of the payout that completed it                                                     |
| payout_booking_id | uuid             | that payout; FK (`household_id`, `payout_booking_id`) → booking, no action; unique per household |

- **Completing a cycle:** a write that leaves a withdrawal in the current cycle of a goal whose rhythm is not `none` and takes the saved amount from above 0 to exactly 0 completes the cycle – by creating, editing, moving or restoring a booking, never by deleting one, and whether the target was reached or not. In the same transaction it writes the row, raises `goal.cycle_no` and moves the due date to the first date `due_anchor` + k × rhythm after both the old due date and the payout (month ends clamp; past 2199-12-31 there is none; no due date stays none). `nextRepeatDate()` in `packages/shared` calculates it.
- **Reopening:** while the current cycle has no bookings (deleted ones do not count), the payout that completed the cycle just before it can be deleted. The row goes, `cycle_no` goes back, and the due date goes back to `goal_cycle.due_date` unless `due_chosen_cycle_no` is the current cycle, that is unless the user has chosen a due date or rhythm since. Restoring the payout completes the cycle again.

### booking (formerly `transaction`)

| Column       | Type                 | Note                                                                  |
| ------------ | -------------------- | --------------------------------------------------------------------- |
| id           | uuid PK              | from the device                                                       |
| household_id | uuid → household     |                                                                       |
| goal_id      | uuid                 | FK (`household_id`, `goal_id`) → goal                                 |
| cycle_no     | int                  | the cycle of the goal it belongs to; server-owned                     |
| type         | text                 | `in` / `out`                                                          |
| amount_cents | bigint               | 1 to 99,999,999,999; the direction is in `type`                       |
| booking_date | date                 | 2000-01-01 up to tomorrow in UTC when written                         |
| note         | text null            | 1–140 characters, trimmed; several lines, no other control characters |
| created_by   | uuid null → app_user | `ON DELETE SET NULL` (“Deleted user”)                                 |
| created_at   | timestamptz          |                                                                       |
| edited_at    | timestamptz null     | set when an edit changes a value                                      |
| deleted_at   | timestamptz null     | soft delete for Undo (see [Rules](#rules))                            |
| source       | text                 | `manual` (default) / `rate`; stays after every edit                   |
| rate_id      | uuid null            | FK (`household_id`, `rate_id`) → rate; only with `source = rate`      |

Constraints and indexes (migration `Bookings1797280000000`): unique (`household_id`, `id`); FK (`household_id`, `goal_id`) → goal, `ON DELETE CASCADE`; checks for `type`, the ranges and the note; (`household_id`, `booking_date` desc, `created_at` desc, `id` desc) where not deleted, for the list; (`household_id`, `goal_id`, `cycle_no`); `created_by`; `deleted_at` where deleted, for the purge.

- **Saved amount:** the deposits minus the withdrawals of the current cycle that are not deleted. Every write – create, edit, move, delete, restore – keeps it between 0 and 99,999,999,999 for every goal it touches, under the lock of the household row. Only the total counts, not the order of the booking dates.
- A booking of a completed cycle keeps its goal, type and amount; its date and note can change (the date of the payout moves `goal_cycle.ended_on` with it). It cannot be deleted, except the payout that reopens a cycle (see [goal_cycle](#goal_cycle)).
- Restoring is possible for 10 minutes after the delete and only while the booking's cycle is still the current one and the saved amount stays in its range.
- `source` and `rate_id` (migration `Rates1797290000000`): a booking that a savings rate made has `source = rate` and its rate. It can be edited, moved, deleted and restored like any other and keeps both. Deleting the rate (with its goal) clears only `rate_id` (`ON DELETE SET NULL (rate_id)`); `source` stays. Unique (`rate_id`, `booking_date`) where `rate_id` is not null, deleted bookings included: each date of a rate is booked once, and a date whose booking the user deleted is not booked again.
- Bookings are not in the audit log.

### rate (savings rate)

| Column         | Type                 | Note                                                                                             |
| -------------- | -------------------- | ------------------------------------------------------------------------------------------------ |
| id             | uuid PK              | from the device; unique (`household_id`, `id`)                                                   |
| household_id   | uuid → household     |                                                                                                  |
| goal_id        | uuid                 | FK (`household_id`, `goal_id`) → goal, `ON DELETE CASCADE`                                       |
| amount_cents   | bigint               | 1 to 99,999,999,999                                                                              |
| rhythm         | jsonb                | like `goal.repeat_rule`, without `none`                                                          |
| start_date     | date                 | first deposit; every date is `start_date` + k × rhythm                                           |
| end_rule       | jsonb                | `{ type: never }`, `{ type: goal }`, `{ type: date, date }`, `{ type: count, count }` (1–999)    |
| executed_count | int                  | number of booked dates; server-owned                                                             |
| last_run_on    | date null            | the last date that was booked or passed; server-owned                                            |
| status         | text                 | `active` / `ended`                                                                               |
| ended_at       | date null            | the day it ended, in the household; set exactly when `status = ended`                            |
| created_by     | uuid null → app_user | `ON DELETE SET NULL`, and null once the user leaves the household; its bookings are in this name |
| created_at     | timestamptz          |                                                                                                  |

Constraints and indexes (migration `Rates1797290000000`): unique (`household_id`, `id`); FK (`household_id`, `goal_id`) → goal, `ON DELETE CASCADE`; checks for the amount, the date ranges, the shapes of `rhythm` and `end_rule`, `status` and `ended_at`; (`household_id`, `goal_id`); (`household_id`) where active, for the daily run; `created_by`.

- **Today** is the calendar date in the time zone of the household ([ADR 0032](../adr/0032-time-zone-per-household.md)). A date d is due when `last_run_on` < d ≤ today. A due date is a deposit (`in`) of `amount_cents` on d, through the same rules as every booking (saved amount, cycles, `goalReached`); then `executed_count` + 1 and `last_run_on` = d. Creating and editing a rate book what is due at once; the daily run books the rest and catches up.
- **Start date:** today or later when created or changed; an unchanged start date may be in the past. Editing keeps the bookings, `executed_count` and `last_run_on`, so a past date is never booked again.
- **End rules:** `goal` ends the rate before a date once the goal is reached, and with the deposit that reaches it, also for a repeating goal; `date` books nothing after the date and ends the rate once today has passed it; `count` ends it when `executed_count` reaches it (an edit may not set it lower; equal ends the rate). A deposit the saved amount cannot take (`SAVED_TOO_HIGH`) ends the rate too. An ended rate cannot be edited or started again.
- **Creator:** a member who leaves or is removed is no longer the creator of rates in the household: `created_by` becomes null in the transaction that ends the membership. The rates keep running, and their later bookings have `created_by` null (“Deleted user”). A changed role or `can_edit` changes nothing ([ADR 0025](../adr/0025-savings-rates-run-in-the-api-process.md)).
- At most 10 active rates per goal. Rates are not in the audit log.

## Tax exemption (E2)

German _Freistellungsaufträge_: an instruction to a bank not to withhold capital-gains tax up to an amount; the total across all banks is capped by the saver's allowance (_Sparer-Pauschbetrag_). Since [ADR 0002](../adr/0002-tax-exemption-per-person.md) the holder is a **person or a couple**, not the household. Screens and first scope: [ADR 0027](../adr/0027-tax-exemption-screens-and-first-scope.md).

**Ownership.** All exemption data of one holder – the holder, its persons, years, orders and usages – lives in **one household: the private household of the user who manages it** (the managing user, the only member and admin of that household). All these tables share `household_id`, so the composite foreign keys hold. Other households see the data only through an explicit share (`exemption_share`) while their `share_exemption` switch is on; reads through such a household are read-only ([ADR 0011](../adr/0011-household-permissions-and-isolation.md#exception-tax-exemption-shared-into-another-household)).

### person

| Column       | Type                 | Note                                                                                   |
| ------------ | -------------------- | -------------------------------------------------------------------------------------- |
| id           | uuid PK              | unique (`household_id`, `id`)                                                          |
| household_id | uuid → household     | the owning household; always a private household (checked in the service)              |
| user_id      | uuid null → app_user | optional link “this person is that app user”; `ON DELETE SET NULL` (the person stays)  |
| display_name | text null            | 1–60 characters, trimmed; null for the user's own person, which shows the account name |
| created_by   | uuid null → app_user | `ON DELETE SET NULL`                                                                   |
| created_at   | timestamptz          |                                                                                        |

Unique (`household_id`, `user_id`) where `user_id` is not null: a user appears at most once per household, but may be represented in several households (their own private household and a partner's). Every user gets a person linked to themselves in their private household on sign-up. Further persons are created by the managing user: persons without an account (a child, a partner who does not use the app) In the first version every person the managing user creates has no `user_id`; a link to the partner's app user needs a link request the partner confirms, which comes later (see [defaults](#decided-defaults-for-e2)).

### exemption_holder

The holder of exemption years: one person (single assessment) or a couple (joint assessment).

| Column            | Type                 | Note                                                                        |
| ----------------- | -------------------- | --------------------------------------------------------------------------- |
| id                | uuid PK              | unique (`household_id`, `id`)                                               |
| household_id      | uuid → household     | the owning household                                                        |
| person_id         | uuid                 | FK (`household_id`, `person_id`) → person                                   |
| partner_person_id | uuid null            | FK (`household_id`, `partner_person_id`) → person; set for a couple (joint) |
| created_by        | uuid null → app_user | `ON DELETE SET NULL`                                                        |
| created_at        | timestamptz          |                                                                             |

`CHECK (partner_person_id IS NULL OR partner_person_id <> person_id)`. Unique per household and set of persons (expression index on `least` / `greatest` of the two person ids). Both persons are in the same household by the composite keys. A person cannot be deleted while a holder refers to it (`ON DELETE NO ACTION`); the service deletes the person's holders without years first (see the implementation notes). The assessment (`single` / `joint`) is derived: joint when `partner_person_id` is set.

### exemption_share

Shares a holder's exemption data into another household. The one deliberate reference across households ([ADR 0011](../adr/0011-household-permissions-and-isolation.md#exception-tax-exemption-shared-into-another-household)).

| Column       | Type                    | Note                                                                                            |
| ------------ | ----------------------- | ----------------------------------------------------------------------------------------------- |
| household_id | uuid → household        | the household that may read the data (never the owning one, never private); `ON DELETE CASCADE` |
| holder_id    | uuid → exemption_holder | plain foreign key to `exemption_holder(id)` on purpose; `ON DELETE CASCADE`                     |
| shared_by    | uuid null → app_user    | `ON DELETE SET NULL`                                                                            |
| created_at   | timestamptz             |                                                                                                 |

PK (`household_id`, `holder_id`). Only the managing user (the admin of the owning household) creates or removes a share, and only into a shared household they are a member of. When the managing user leaves or is removed from that household, their shares into it are deleted. The data is visible in the household only while the share exists **and** the household's `share_exemption` is on. Index on `holder_id`.

- The database cannot check a share: that the household is a shared one and the user a member of it is checked by the API, under the locks below.
- **End of a share:** by the managing user, with the membership of the managing user (leaving, being removed, deleting the account; in the same transaction, found by the household that owns the holder), with the household it leads into, and with its holder. A new membership does not bring it back.
- **Locks:** sharing and unsharing lock the rows of **both** households in the order of their ids and then read the holder and the membership again, so sharing and leaving at the same time leave no share behind. A holder is deleted (with its person) under the lock of its own household only; so everything that deletes several shares – the end of a membership, dissolving a household, deleting a person – first locks the share rows in the order (`household_id`, `holder_id`).

### exemption_allowance

Reference data, not tenant data: `tax_year` (int PK), `single_cents`, `joint_cents`. Seeded by a migration: up to 2022 `80100` / `160200`, from 2023 `100000` / `200000`. There is no foreign key from `exemption_year`: the service uses the latest row with `tax_year` ≤ the year's tax year, so a new year needs no new row unless the amounts change.

### exemption_year

| Column       | Type             | Note                                                                 |
| ------------ | ---------------- | -------------------------------------------------------------------- |
| id           | uuid PK          | unique (`household_id`, `id`) and (`household_id`, `id`, `tax_year`) |
| household_id | uuid → household | the owning household                                                 |
| holder_id    | uuid             | FK (`household_id`, `holder_id`) → exemption_holder                  |
| tax_year     | int              | no foreign key to `exemption_allowance`                              |
| rolled_over  | boolean          | orders were carried over into the next year                          |
| created_at   | timestamptz      |                                                                      |

Unique (`holder_id`, `tax_year`). The allowance is `single_cents` or `joint_cents` of the applicable `exemption_allowance` row, by the holder's assessment.

### exemption_year_person

One row per person of the year's holder (one for single, two for joint), written by the service in the same transaction as the year; a deferred constraint trigger checks that the rows match the holder.

| Column            | Type | Note                                                                  |
| ----------------- | ---- | --------------------------------------------------------------------- |
| household_id      | uuid |                                                                       |
| exemption_year_id | uuid | FK (`household_id`, `exemption_year_id`, `tax_year`) → exemption_year |
| person_id         | uuid | FK (`household_id`, `person_id`) → person                             |
| tax_year          | int  | copied from the year, kept equal by the composite key                 |

PK (`exemption_year_id`, `person_id`). Unique (`person_id`, `tax_year`): a person has one allowance per year (a person cannot be in a single and a joint year of the same tax year). The check is per owning household; FinTrack does not look into other households to compare linked users.

### exemption_order

| Column            | Type        | Note                                                                                        |
| ----------------- | ----------- | ------------------------------------------------------------------------------------------- |
| id                | uuid PK     | unique (`household_id`, `id`)                                                               |
| household_id      | uuid        |                                                                                             |
| exemption_year_id | uuid        | FK (`household_id`, `exemption_year_id`) → exemption_year                                   |
| bank_key          | text null   | catalogue bank                                                                              |
| bank_name         | text null   | own bank, 1–60 characters; `CHECK ((bank_key IS NULL) <> (bank_name IS NULL))`: exactly one |
| amount_cents      | bigint      | 1 to 99,999,999,999 (an order of 0 is deleted instead)                                      |
| created_at        | timestamptz | order of the orders of a year, then `id`                                                    |

Unique index (`exemption_year_id`, `coalesce(bank_key, lower(bank_name))`): a bank only once per year. The sum of the orders of a year must not exceed its allowance (checked in the service). An order references a **bank**, legally correct because orders are per bank; the B12 picker lists first the banks of the accounts the user may see in any of their households (`GET /api/households/:hid/exemption-banks`, as the accounts list decides), then the rest of the catalogue, plus “Other bank”. An order cannot be lowered below the sum of its usages (`422 EXEMPTION_ORDER_BELOW_USAGE`) or deleted while it has usages (`409 EXEMPTION_ORDER_HAS_USAGES`).

### exemption_usage

| Column       | Type                 | Note                                                                                          |
| ------------ | -------------------- | --------------------------------------------------------------------------------------------- |
| id           | uuid PK              | from the device                                                                               |
| household_id | uuid                 |                                                                                               |
| order_id     | uuid                 | FK (`household_id`, `order_id`) → exemption_order                                             |
| amount_cents | bigint               | 1 to 99,999,999,999                                                                           |
| usage_date   | date                 | in the tax year of the order, not after today (Europe/Berlin; checked in the service)         |
| note         | text null            | one line, 1 to 140 characters                                                                 |
| account_id   | uuid null            | informational; FK (`household_id`, `account_id`) → account, `ON DELETE SET NULL (account_id)` |
| created_by   | uuid null → app_user | `ON DELETE SET NULL`                                                                          |
| created_at   | timestamptz          |                                                                                               |
| deleted_at   | timestamptz null     | soft delete for Undo (see [Rules](#rules))                                                    |

The groundwork's `exemption_year_id` on the usage is dropped (it was redundant with `order_id` and could disagree). `account_id` can only point to an account of the owning (private) household. The active usages of an order never exceed its amount: the order is the cap (`422 EXEMPTION_ORDER_EXCEEDED`), checked under the lock of the household row and then of the year row on create, edit and restore.

### Implementation notes for E2

Migration `TaxExemption1797320000000` creates `person`, `exemption_holder`, `exemption_allowance` (with its two rows), `exemption_year`, `exemption_year_person` and `exemption_order`; Migration `ExemptionUsages1797330000000` adds `exemption_usage` and allows the notification kind `exemption80`; `ExemptionShares1797340000000` adds `exemption_share`. Every table refers to `household` with `ON DELETE CASCADE`, so deleting the private household removes all of it.

- **The own person.** Every user has a person with `user_id` set in their private household: created with the account (setup, registration, invitation) and, for users who existed before, by the migration. Its `display_name` is null, and the API shows the current name of the account; `CHECK (user_id IS NOT NULL OR display_name IS NOT NULL)`. It cannot be renamed or deleted (`409 PERSON_IS_ACCOUNT_OWNER`). Because of the check, an `app_user` row cannot be deleted while its own person survives; account deletion removes the private household first.
- A household has at most 20 persons (`PERSONS_PER_HOUSEHOLD`), counted under the lock of the household row (`409 PERSONS_LIMIT_REACHED`).
- Holders are created by the years. Deleting a person deletes their holders that have no years, a couple's too (the partner stays), in the same transaction; while one of their holders has a year, the person cannot be deleted (`409 PERSON_HAS_HOLDERS`).
- `exemption_year.tax_year` is from 2009 to 2199 in the database; the API allows 2009 to the current year, and the next one from 1 October in Europe/Berlin.
- The trigger `tg_exemption_year_person_holder` (and `tg_exemption_year_holder` on `exemption_year`) runs at the commit and refuses a year whose rows in `exemption_year_person` are not exactly the persons of its holder.
- Writes take the lock of the household row and then of the year row (`FOR UPDATE`) before the sum of the orders is read, so the sum never exceeds the allowance.
- Year, order, usage and person ids come from the device (UUID v7); holders and the year a take-over creates get their ids from the server.
- Usages are written under the same two locks; their sum per order is read under the year lock, so two parallel usages cannot together exceed the order. A deleted usage no longer counts; its restore within 10 minutes is refused when it no longer fits (`409 RESTORE_NOT_POSSIBLE`). Deleting an order with only deleted usages removes those first, in the same transaction; a take-over never copies usages.
- `exemption80` is written in the transaction of the change that takes an order from below 80 % used to 80 % or more (`used × 100 ≥ amount × 80`): a new, edited or restored usage, or a lower order amount. Staying above writes nothing; dropping below and reaching 80 % again writes a new one.

### Decided defaults for E2

Decided by the owner on 2026-12-18 ([ADR 0027](../adr/0027-tax-exemption-screens-and-first-scope.md)); points 2, 3, 9 and 11 differ from the earlier proposal:

1. Who edits: only the managing user, in the owning private household. Households the holder is shared into see it read-only.
2. Switching single → joint mid-year (B15): the year moves to the couple's holder (created if needed). If the partner person already has a year of the same tax year in this household, the switch is refused (`409 EXEMPTION_PARTNER_HAS_YEAR`); merging two years comes later. Shares belong to the holder, so B15 shows where the new holder is shared.
3. Separation or death mid-year: no mid-year split. For the next year the managing user switches B15 to single assessment (possible when the orders fit into the single allowance) or starts the year without orders.
4. A joint year has only joint orders; individual orders under joint assessment are out of scope.
5. Usages are not split per person within a joint year.
6. Children: allowed as persons without an account, single assessment only; _NV-Bescheinigung_ out of scope.
7. Exemption data is never copied into another household; it appears there only through `exemption_share` plus `share_exemption`.
8. Account deletion deletes the private household and with it all exemption data the user manages (persons, holders, years, orders, usages, shares). Persons in other users' households that were linked to the user keep existing with `user_id = null`.
9. `exemption80` goes to the managing user for every holder they manage (also a child), and later also to users linked to a person of the holder.
10. Prototype data (exemption per household) maps to a single holder of the household creator's person, in the creator's private household.
11. Persons the managing user creates are never linked to an app user in the first version; a link request the partner confirms comes later. Because of `CHECK (user_id IS NOT NULL OR display_name IS NOT NULL)`, linking will have to copy the name into `display_name` of a linked person in another household before the user row is deleted (`ON DELETE SET NULL` would otherwise fail).
12. A new tax year: the orders of the previous year can be taken over (bank and amount, usage 0) through `rollover`; the next tax year can be chosen from 1 October (Europe/Berlin).

## Household isolation

Composite foreign keys (each parent has a unique key on (`household_id`, `id`)):

| Child                 | Columns                                           | Parent           | On delete                       |
| --------------------- | ------------------------------------------------- | ---------------- | ------------------------------- |
| goal                  | (`household_id`, `account_id`)                    | account          | no action                       |
| goal_cycle            | (`household_id`, `goal_id`)                       | goal             | cascade                         |
| rate                  | (`household_id`, `goal_id`)                       | goal             | cascade                         |
| booking               | (`household_id`, `goal_id`)                       | goal             | cascade                         |
| booking               | (`household_id`, `rate_id`)                       | rate             | `SET NULL (rate_id)`            |
| exemption_holder      | (`household_id`, `person_id`)                     | person           | no action                       |
| exemption_holder      | (`household_id`, `partner_person_id`)             | person           | no action                       |
| exemption_year        | (`household_id`, `holder_id`)                     | exemption_holder | cascade                         |
| exemption_year_person | (`household_id`, `exemption_year_id`, `tax_year`) | exemption_year   | cascade                         |
| exemption_year_person | (`household_id`, `person_id`)                     | person           | no action                       |
| exemption_order       | (`household_id`, `exemption_year_id`)             | exemption_year   | cascade                         |
| exemption_usage       | (`household_id`, `order_id`)                      | exemption_order  | no action (only without usages) |
| exemption_usage       | (`household_id`, `account_id`)                    | account          | `SET NULL (account_id)`         |
| notification          | (`household_id`, `user_id`)                       | household_member | cascade (the membership ends)   |

“No action” (not `RESTRICT`) is checked at the end of the statement, so deleting a whole household cascades cleanly through the plain `household_id` keys. Deleting an order first purges its soft-deleted usages.

Plain foreign keys to `household(id)` (`ON DELETE CASCADE`): `account`, `goal`, `goal_cycle`, `rate`, `booking`, `person`, `exemption_holder`, `exemption_year`, `exemption_year_person`, `exemption_order`, `exemption_usage`, `exemption_share`, `household_member`, `household_invitation`, `bank_logo`, `notification`.

The only reference across households is `exemption_share.holder_id`; the guard rule for it is in [ADR 0011](../adr/0011-household-permissions-and-isolation.md#exception-tax-exemption-shared-into-another-household).

## Account deletion

`POST /api/auth/account/deletion` ([B26](screens/B26-delete-account.md)) deletes the `app_user` row. What that means for the tables that exist today:

| Table                                                                                                                                         | What happens                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app_user`, `user_session` (signed-in and pending), `user_totp`, `user_recovery_code`, `user_preferences`, `password_reset_token` of the user | deleted                                                                                                                                                                                                                                                                                                                                                                            |
| `household`                                                                                                                                   | the private one is deleted with all its rows, and a shared one with its last member; otherwise `created_by` becomes null                                                                                                                                                                                                                                                           |
| `household_member`                                                                                                                            | deleted; the longest-standing other member, active ones first, becomes admin if no other active admin remains                                                                                                                                                                                                                                                                      |
| `notification`                                                                                                                                | the user's are deleted, in every household. The `householdActivity` of other members about the user lose `memberName` and `memberId` (“Deleted user”), in every household; the deletion itself is told as `left` without a name                                                                                                                                                    |
| `account` in a shared household                                                                                                               | stays; `owner_id` and `created_by` become null                                                                                                                                                                                                                                                                                                                                     |
| `goal` in a shared household                                                                                                                  | stays; `created_by` becomes null                                                                                                                                                                                                                                                                                                                                                   |
| `bank_logo` in a shared household                                                                                                             | stays; `uploaded_by` becomes null                                                                                                                                                                                                                                                                                                                                                  |
| `person`, `exemption_holder`, `exemption_year`, `exemption_year_person`, `exemption_order`                                                    | in the private household only, so deleted with it                                                                                                                                                                                                                                                                                                                                  |
| `exemption_share`                                                                                                                             | deleted: with the holder, or with the membership in the household it leads into                                                                                                                                                                                                                                                                                                    |
| `rate` in a shared household                                                                                                                  | stays and keeps booking; `created_by` becomes null, so its new bookings say “Deleted user”                                                                                                                                                                                                                                                                                         |
| `household_invitation`, `app_invitation`                                                                                                      | finished ones bound to the user's address or accepted by the user are deleted. Open household invitations the user sent are revoked, as after leaving. What stays has no `created_by` or `accepted_by` and goes 30 days after it ended: one the user sent to somebody else, and one that somebody else sent to the user's address and that is still open (at most 7 days, then 30) |
| `password_reset_token` the user created for others, `instance_settings`                                                                       | stay; `created_by` and `updated_by` become null. The user named by `admin_user_id` cannot be deleted                                                                                                                                                                                                                                                                               |
| `audit_event`                                                                                                                                 | stays for 180 days. `actor_user_id` becomes null; `target_id` still holds the id of the deleted user where they were the target, `meta.previousAdminId` where they were the administrator before, and `meta.ip` the client address. No name and no e-mail address                                                                                                                  |
| `rate_limit_counter`                                                                                                                          | hashes only (of the user id, the normalised e-mail address or the client address), deleted once the longest window has passed                                                                                                                                                                                                                                                      |

Two tests guard this (`account-removal.spec.ts`): one looks for the id, the name and the address of a deleted user in every column of the tables it has filled, the other checks that every reference to `app_user` in the schema is `ON DELETE CASCADE` or `SET NULL`, except `instance_settings.admin_user_id`. A new table that holds something of a user needs a row in the first test and here.

**Order of locks:** `instance_settings`, then `household` (by id), then `app_user` (by id; `lockUsers` for more than one), then rows that belong to the user and `exemption_share` (by household and holder). Every transaction that takes more than one of them keeps this order, so none waits for another in a circle.

## Derived values (not stored)

| Value                          | Calculation                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------ |
| Saved amount of a goal         | sum `in` − sum `out` of the bookings with `goal.cycle_no` (not deleted), in the goal query       |
| Progress                       | `goalProgress()`: saved / target, 0–100 %, 100 % only when reached; reached = saved ≥ target     |
| Total balance                  | sum of `balance_cents` of the household's accounts                                               |
| Oldest balance                 | smallest `balance_updated_at` of the accounts                                                    |
| Paid in (S01)                  | sum `in` of the bookings (not deleted, every cycle) dated in the month of today in the household |
| Deposits per month (S01)       | sum `in` and sum `out` per month of the booking date, like “Paid in”                             |
| Saved over time (S01)          | saved amount of all goals now, minus what was booked after the end of the month                  |
| Savings rates per month (S01)  | sum of the active rates × deposits a year / 12 (52 weeks, 365 days), rounded once at the end     |
| Next date of a savings rate    | from `start_date`, `rhythm`, `last_run_on`; month ends clamp to the last day (31st → 30th/28th)  |
| Booked sum of a savings rate   | sum of the bookings with its `rate_id` that are not deleted, in every cycle                      |
| Rates of a goal (S02)          | number of active rates, and amount and rhythm of the only one                                    |
| Exemption used                 | sum of the usages (not deleted) per order or per year                                            |
| Allowance of an exemption year | latest `exemption_allowance` row with `tax_year` ≤ the year, by the holder’s assessment          |
| Invitation status              | from `revoked_at`, `accepted_at`, `expires_at`                                                   |

## Background jobs (pg-boss)

| Job                        | When                                                   | What                                                                                                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rates.run`                | daily, when it is 06:00 in the household, and on start | book due dates of all active savings rates, catch up missed ones; check the end rule (goal reached, date, count); one `rateExecuted` per rate (with `count` and `totalCents` after a catch-up) and `goalReached` in the same transaction |
| `notify.rate-reminder`     | daily, after `rates.run`                               | `rateReminder`: the next deposit of an active rate, at most `lead` days ahead                                                                                                                                                            |
| `notify.goal-due`          | daily, after `rates.run`                               | `goalDue`: a goal that is not reached, due at most `lead` days ahead                                                                                                                                                                     |
| `notify.account-attention` | daily, after `rates.run`                               | `accountAttention`: accounts whose check (balance older than 30 days, not ignored) became due at most 7 days ago, once per time                                                                                                          |
| `cleanup.security`         | hourly                                                 | delete expired sessions, pre-sessions, reset tokens, rate-limit windows; invitations and audit events older than their retention                                                                                                         |
| `cleanup.deleted`          | hourly                                                 | purge bookings and usages whose `deleted_at` is older than 24 hours                                                                                                                                                                      |

A payout completes its cycle in the transaction of the write, not in a job (see [goal_cycle](#goal_cycle)). `rateExecuted` and `goalReached` are made in the transaction of the booking, by a user or by `rates.run` ([ADR 0026](../adr/0026-notifications-in-the-app.md)).

Until pg-boss arrives, `rates.run` is a timer in the API process (`RatesRun`, [ADR 0025](../adr/0025-savings-rates-run-in-the-api-process.md)): once at start for every household, and then for each household when it is 06:00 in its time zone ([ADR 0032](../adr/0032-time-zone-per-household.md)); the timer looks at every quarter of an hour whether that is so somewhere. The whole run holds a PostgreSQL advisory lock, so a second API process skips it; each rate is booked in its own transaction under the lock of its household, and one that fails is retried by the next run. After the bookings, a run in which no rate failed writes its end into [`job_run`](#job_run), unless a rate of another time zone failed and was not made up for yet; if that fails, it is only logged. The three `notify.*` jobs are one run after it, on the same timer (`NotificationsRun`, [ADR 0026](../adr/0026-notifications-in-the-app.md)), under an advisory lock of its own and with one transaction per household under its lock; the dedupe key of `notification` keeps repeats out. `cleanup.deleted` runs as a timer in the API process like `cleanup.security` (`DeletedCleanup`), for bookings and usages. `cleanup.security` runs as a timer in the API process (at start, then hourly) and deletes expired sessions, pre-sessions, expired password reset tokens, rate-limit windows, and invitations and audit events past their retention (rows another transaction has locked wait for the next run); an expired session is also deleted when it is presented.

## From the prototype to the seed

The prototype's demo data (German) is the source for the seed; the seed itself comes with the API in a later pull request.

1. Map prototype IDs (`g_kfz`, `acc_ing`, `tx_…`) to UUIDs with a fixed mapping (UUIDv5 of the old ID) kept in `packages/shared`, so E2E tests have stable paths.
2. Euro amounts × 100 → cents (`Math.round`).
3. Timestamps (ms) → `timestamptz`; relative dates are shifted to the test time when seeding.
4. `prefs` → `user_preferences`, `shares` → `share_*`, `history` → `goal_cycle`, account types as above; the private household “Privat” → `name = null`.
5. Invitation `status` → timestamps (`expired` → `expires_at` in the past); tokens are stored hashed, a test API returns the plain token once.
6. Notifications `title` / `body` → `kind` + `params`.
7. Exemption years of the household → years of a single holder of the creator's person, in the creator's private household.
8. Demo data per language (`SEED_LANG=en` maps the German demo names to English). Demo passwords must pass the password policy (12+ characters, not on the common-password list).
