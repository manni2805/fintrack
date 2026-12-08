# Data model

Imported on 2026-12-08 from the groundwork data model of 30 Nov 2026 (derived from the React prototype “FinTrack – Referenz v1”) and corrected with the review of 7 Dec 2026 and ADRs 0001–0017. Nothing of it is implemented yet; migrations follow this document.

**Diagram:** [`docs/diagrams/erm.d2`](../diagrams/erm.d2), rendered to [`erm.svg`](../diagrams/erm.svg) with `pnpm docs:diagrams`. If this document and `erm.d2` disagree, fix both in the same change.

![Entity relationship model](../diagrams/erm.svg)

## Rules

- PostgreSQL only, access via TypeORM, schema changes only through migrations (never `synchronize`). Constraint and index names are explicit.
- **No SQL reserved words as names.** Renamed against the groundwork: see [Renamed names](#renamed-names).
- Money as integer cents: column type `bigint`, `number` in code, names end in `_cents` (`Cents` in the API).
- **Every business table carries `household_id`** (the tenant, indexed). Parent tables have a unique key `(household_id, id)`; children reference it with **composite foreign keys** `(household_id, parent_id) → parent(household_id, id)`, so the database rejects references across households ([ADR 0011](../adr/0011-household-permissions-and-isolation.md)). Composite keys use `MATCH SIMPLE`: an optional reference (`NULL`) is not checked.
- IDs of records that users create are UUID v7, generated on the device; the server checks version, time window and that the id is new ([ADR 0017](../adr/0017-api-conventions.md)). Server-created rows (sessions, tokens, audit events) get server-generated UUID v7.
- Timestamps as `timestamptz`; plain dates (booking date, due date) as `date`.
- Deleting is a hard delete. "Undo" in a toast re-inserts the deleted record with the same id through the normal create path (same authorisation); it is offered only for leaf records (bookings, usages).
- User references that must survive account deletion (`created_by`, `owner_id`, `uploaded_by`, `person.user_id`) are `ON DELETE SET NULL` and shown as “Deleted user”. Everything that belongs to the user alone (sessions, tokens, preferences, notifications, memberships, push subscriptions) is `ON DELETE CASCADE`.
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
          ├─< password_reset_token            ├─< household_invitation
          ├─< notification                    ├─< bank_logo
          ├─< push_subscription               └─< person ─< exemption_holder >─ exemption_year ─┬─< exemption_order ─< exemption_usage
          └─< audit_event                                                         exemption_allowance ─┘
```

## Instance

### instance_settings

One row (`id = 1`, `CHECK (id = 1)`).

| Column             | Type                 | Note                                                                                                                                                                   |
| ------------------ | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id                 | smallint PK          | always 1                                                                                                                                                               |
| registration_mode  | text                 | `open` / `invite` / `closed`; created from `REGISTRATION_MODE` (default `invite`) on the first start ([ADR 0010](../adr/0010-instance-setup-and-registration-mode.md)) |
| setup_completed_at | timestamptz null     | set by `POST /api/setup`; while null and no user exists, setup is open                                                                                                 |
| updated_at         | timestamptz          |                                                                                                                                                                        |
| updated_by         | uuid null → app_user | `ON DELETE SET NULL`                                                                                                                                                   |

### app_invitation

Invitation to create an account in `invite` mode, created by the instance admin (API or CLI; admin screens later).

| Column      | Type                 | Note                                                                     |
| ----------- | -------------------- | ------------------------------------------------------------------------ |
| id          | uuid PK              |                                                                          |
| email       | citext null          | null for an invitation by link                                           |
| token_hash  | bytea unique         | SHA-256 of the token ([ADR 0012](../adr/0012-passwords-and-sessions.md)) |
| created_by  | uuid null → app_user | `ON DELETE SET NULL`                                                     |
| created_at  | timestamptz          |                                                                          |
| expires_at  | timestamptz          | 7 days                                                                   |
| accepted_by | uuid null → app_user | `ON DELETE SET NULL`                                                     |
| accepted_at | timestamptz null     |                                                                          |
| revoked_at  | timestamptz null     |                                                                          |

Status is derived: revoked → accepted → expired → pending.

## Identity and sessions

### app_user

| Column              | Type               | Note                                                                                  |
| ------------------- | ------------------ | ------------------------------------------------------------------------------------- |
| id                  | uuid PK            |                                                                                       |
| name                | text               |                                                                                       |
| username            | citext null unique | 3–20 characters, a–z, 0–9, dot, underscore; display only (open question: drop for v1) |
| email               | citext unique      |                                                                                       |
| email_verified_at   | timestamptz null   | set when a mail link was used (SMTP only)                                             |
| password_hash       | text               | Argon2id encoded hash (parameters and salt inside)                                    |
| password_pepper_id  | smallint           | which pepper produced the hash; rehash on sign-in when it is not the current one      |
| password_changed_at | timestamptz        |                                                                                       |
| is_instance_admin   | boolean            | true for the user created during setup; more via CLI                                  |
| photo               | bytea null         | re-encoded PNG/WebP, at most 2 MB before re-encoding                                  |
| created_at          | timestamptz        |                                                                                       |

### user_session

Server-side sessions ([ADR 0012](../adr/0012-passwords-and-sessions.md)). A row with `user_id = null` is an **anonymous pre-session** that carries the CSRF token for sign-in, sign-up, setup and reset forms; it expires after 2 hours.

| Column              | Type                 | Note                                              |
| ------------------- | -------------------- | ------------------------------------------------- |
| id                  | uuid PK              | internal; never sent to the client                |
| user_id             | uuid null → app_user | `ON DELETE CASCADE`; null for a pre-session       |
| token_hash          | bytea unique         | SHA-256 of the 256-bit cookie value               |
| csrf_token_hash     | bytea                | SHA-256 of the synchronizer token                 |
| created_at          | timestamptz          |                                                   |
| last_seen_at        | timestamptz          | updated at most once a minute                     |
| idle_expires_at     | timestamptz          | `last_seen_at` + 14 days                          |
| absolute_expires_at | timestamptz          | `created_at` + 30 days                            |
| reauthenticated_at  | timestamptz null     | last password confirmation, for sensitive actions |
| user_agent          | text null            | shortened, for the session list                   |

Index: (`user_id`). A changed password ends every other session of the user.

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
| used_at    | timestamptz null     | single use; a new token invalidates older unused ones                           |

### user_preferences

One row per user (`user_id` PK → `app_user`, `ON DELETE CASCADE`). JSON columns are validated by a schema in `packages/shared`.

| Column              | Type                  | Content                                                                                                                                                                                         |
| ------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| active_household_id | uuid null → household | `ON DELETE SET NULL`; reset when the user leaves or is removed; never used for authorisation                                                                                                    |
| theme               | text                  | `system` (default) / `light` / `dark` ([ADR 0003](../adr/0003-theme-and-accent-as-account-setting.md))                                                                                          |
| accent              | text                  | `petrol` (default) / `blue` / `violet` / `berry` (Pane accents)                                                                                                                                 |
| palette             | text                  | `default` / `soft` (softer chart colours)                                                                                                                                                       |
| language            | text null             | `de` / `en`; null until chosen (the device language applies); set on sign-up from the language used before                                                                                      |
| notifications       | jsonb                 | `rateReminder {on, lead}`, `rateExecuted`, `goalDue {on, lead}`, `goalReached`, `exemption80`, `householdActivity`, `accountAttention`, `lockScreen` (`full` / `noAmounts` default / `minimal`) |
| page_views          | jsonb                 | per household and page (`home`, `account`, `exemption`): visible sections                                                                                                                       |
| page_layouts        | jsonb                 | per household and page: order of the sections                                                                                                                                                   |
| updated_at          | timestamptz           |                                                                                                                                                                                                 |

`PATCH /api/me/preferences` merges `page_views` and `page_layouts` per household and page key instead of replacing the whole object.

### notification

| Column       | Type                  | Note                                                                                                             |
| ------------ | --------------------- | ---------------------------------------------------------------------------------------------------------------- |
| id           | uuid PK               |                                                                                                                  |
| user_id      | uuid → app_user       | recipient; `ON DELETE CASCADE`                                                                                   |
| household_id | uuid null → household | `ON DELETE CASCADE`                                                                                              |
| kind         | text                  | `rateReminder`, `rateExecuted`, `goalDue`, `goalReached`, `exemption80`, `householdActivity`, `accountAttention` |
| params       | jsonb                 | values for the text (`goalName`, `amountCents`, `date` …)                                                        |
| target       | jsonb                 | e.g. `{ "accountId": "…" }`                                                                                      |
| created_at   | timestamptz           |                                                                                                                  |
| read_at      | timestamptz null      |                                                                                                                  |

The client renders the text in the reader's current language from `notification.<kind>.title` / `.body`. Web Push needs the text at send time: the server renders it in `user_preferences.language` (fallback `en`). Retention: the newest 80 per user. `householdActivity` is shown only while the recipient is a member of that household; it is deleted when the member leaves. `exemption80` goes only to users linked to a holder of the exemption year.

### push_subscription

`id`, `user_id` (→ `app_user`, `ON DELETE CASCADE`), `endpoint` (https, allow-listed push service host), `p256dh`, `auth`, `created_at`. Optional feature (Web Push).

### audit_event

| Column        | Type                 | Note                                                               |
| ------------- | -------------------- | ------------------------------------------------------------------ |
| id            | uuid PK              |                                                                    |
| at            | timestamptz          |                                                                    |
| actor_user_id | uuid null → app_user | `ON DELETE SET NULL`                                               |
| household_id  | uuid null            | no foreign key: events outlive the household                       |
| action        | text                 | e.g. `auth.signIn.failed`, `invitation.accepted`, `export.created` |
| target_type   | text null            |                                                                    |
| target_id     | uuid null            |                                                                    |
| meta          | jsonb                | no passwords, tokens, amounts, notes or e-mail addresses           |

Retention: 180 days (proposal).

### rate_limit_counter

`key_hash` (bytea, SHA-256 of the limiter name plus IP or account), `window_start` (timestamptz), `hits` (int); PK (`key_hash`, `window_start`). Expired windows are deleted by a job.

## Households

### household

| Column                                                    | Type                 | Note                                                                                                                                                                |
| --------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id                                                        | uuid PK              |                                                                                                                                                                     |
| name                                                      | text null            | at most 30 characters; `CHECK (is_private OR name IS NOT NULL)`; null = the untouched private household, rendered as `household.privateName` (“Privat” / “Private”) |
| is_private                                                | boolean              | exactly one private household per user, created on sign-up, cannot be shared or deleted                                                                             |
| share_goals, share_rates, share_balances, share_exemption | boolean              | sharing switches; always true in the private household                                                                                                              |
| created_by                                                | uuid null → app_user | `ON DELETE SET NULL`                                                                                                                                                |
| created_at                                                | timestamptz          |                                                                                                                                                                     |

### household_member

PK (`household_id`, `user_id`); `household_id` → `household` (`ON DELETE CASCADE`), `user_id` → `app_user` (`ON DELETE CASCADE`); `role` (`admin` | `member`), `can_edit` boolean, `joined_at`. Every shared household has at least one `admin` (checked in the service, in a transaction). On account deletion the admin role passes to the longest-standing member; the last member's departure deletes the household.

### household_invitation

| Column       | Type                 | Note                                                                  |
| ------------ | -------------------- | --------------------------------------------------------------------- |
| id           | uuid PK              |                                                                       |
| household_id | uuid → household     | never a private household                                             |
| email        | citext null          | null for an invitation by link                                        |
| via          | text                 | `email` / `link`                                                      |
| token_hash   | bytea unique         | SHA-256; the link is shown once after creation                        |
| can_edit     | boolean              | permission granted on acceptance                                      |
| created_by   | uuid null → app_user | `ON DELETE SET NULL`                                                  |
| created_at   | timestamptz          |                                                                       |
| expires_at   | timestamptz          | 7 days; “Send again” / “Renew link” creates a new token and resets it |
| accepted_by  | uuid null → app_user | `ON DELETE SET NULL`                                                  |
| accepted_at  | timestamptz null     |                                                                       |
| revoked_at   | timestamptz null     |                                                                       |

Status is derived: `revoked` (revoked_at) → `accepted` (accepted_at) → `expired` (expires_at < now) → `pending`.

### bank_logo

Own logos of a household: PK (`household_id`, `bank_key`), `image` (bytea, PNG 128 px, re-encoded), `uploaded_by` (uuid null → `app_user`, `ON DELETE SET NULL`), `uploaded_at`. Bundled logos are not part of the repository; see [S17](screens/S17-banks-and-logos.md).

## Saving

### account

| Column               | Type                 | Note                                                                                                                  |
| -------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------- |
| id                   | uuid PK              | unique (`household_id`, `id`)                                                                                         |
| household_id         | uuid → household     |                                                                                                                       |
| owner_id             | uuid null → app_user | the user who maintains it; informational, no tax meaning; `ON DELETE SET NULL`                                        |
| name                 | text                 | unique within the household (case-insensitive)                                                                        |
| type                 | text                 | `checking` / `savings` / `depot` / `cash` (+ more); prototype `giro` / `tagesgeld` / `depot` / `bargeld` map to these |
| kind                 | text                 | `manual` (the only kind; no online banking)                                                                           |
| bank_key             | text null            | key from the bank catalogue (`sparkasse`, `ing`)                                                                      |
| bank_name            | text null            | own bank                                                                                                              |
| balance_cents        | bigint               |                                                                                                                       |
| balance_updated_at   | timestamptz          | basis for “Check balance” (older than 30 days)                                                                        |
| attention_ignored_at | timestamptz null     | “Ignore” on the S07 banner: no “Check balance” for another 30 days (proposal)                                         |
| created_by           | uuid null → app_user | `ON DELETE SET NULL`                                                                                                  |
| created_at           | timestamptz          |                                                                                                                       |

### goal (savings goal)

| Column           | Type                 | Note                                                                                                        |
| ---------------- | -------------------- | ----------------------------------------------------------------------------------------------------------- |
| id               | uuid PK              | unique (`household_id`, `id`)                                                                               |
| household_id     | uuid → household     |                                                                                                             |
| account_id       | uuid                 | FK (`household_id`, `account_id`) → account (`household_id`, `id`)                                          |
| name             | text                 | unique within the household                                                                                 |
| icon             | text                 | icon name (`GOAL_ICONS`)                                                                                    |
| target_cents     | bigint               | > 0                                                                                                         |
| due_date         | date null            |                                                                                                             |
| repeat           | jsonb                | `{type: none, weekly, monthly, quarterly, halfyearly, yearly, custom; every; unit: day, week, month, year}` |
| cycle            | int                  | current cycle, starts at 1; server-owned                                                                    |
| cycle_started_at | date                 |                                                                                                             |
| reached_at       | date null            | set when the cycle's balance reaches the target                                                             |
| created_by       | uuid null → app_user | `ON DELETE SET NULL`                                                                                        |
| created_at       | timestamptz          |                                                                                                             |

### goal_cycle

One row per completed cycle: PK (`goal_id`, `cycle`); `household_id`; FK (`household_id`, `goal_id`) → goal; `due_date` null, `paid_out_cents`, `ended_at`.

### booking (formerly `transaction`)

| Column       | Type                 | Note                                           |
| ------------ | -------------------- | ---------------------------------------------- |
| id           | uuid PK              | from the device                                |
| household_id | uuid → household     |                                                |
| goal_id      | uuid                 | FK (`household_id`, `goal_id`) → goal          |
| cycle        | int                  | the goal's cycle at booking time; server-owned |
| type         | text                 | `in` / `out`                                   |
| amount_cents | bigint               | > 0; the direction is in `type`                |
| booking_date | date                 |                                                |
| note         | text                 | at most 140 characters                         |
| source       | text                 | `manual` / `rate`; server-owned                |
| rate_id      | uuid null            | FK (`household_id`, `rate_id`) → rate          |
| created_by   | uuid null → app_user | `ON DELETE SET NULL` (“Deleted user”)          |
| created_at   | timestamptz          |                                                |
| edited_at    | timestamptz null     |                                                |

Indexes: (`household_id`, `booking_date` desc), (`goal_id`, `cycle`), (`rate_id`). Unique (`rate_id`, `booking_date`) prevents a savings rate from being booked twice.

### rate (savings rate)

| Column         | Type                 | Note                                            |
| -------------- | -------------------- | ----------------------------------------------- |
| id             | uuid PK              | unique (`household_id`, `id`)                   |
| household_id   | uuid → household     |                                                 |
| goal_id        | uuid                 | FK (`household_id`, `goal_id`) → goal           |
| amount_cents   | bigint               | > 0                                             |
| rhythm         | jsonb                | like `goal.repeat`                              |
| start_date     | date                 | first deposit; determines all dates             |
| end_rule       | jsonb                | `{type: never, goal, date, count; date; count}` |
| executed_count | int                  | number of executed dates; server-owned          |
| last_run_on    | date null            |                                                 |
| status         | text                 | `active` / `ended`                              |
| ended_at       | date null            |                                                 |
| created_by     | uuid null → app_user | `ON DELETE SET NULL`                            |
| created_at     | timestamptz          |                                                 |

## Tax exemption (E2)

German _Freistellungsaufträge_: an instruction to a bank not to withhold capital-gains tax up to an amount; the total across all banks is capped by the saver's allowance (_Sparer-Pauschbetrag_). Since [ADR 0002](../adr/0002-tax-exemption-per-person.md) the holder is a **person or a couple**, not the household. The structure below follows the review sketch; the screens are a UI proposal pending the owner's approval.

### person

| Column       | Type                        | Note                                                     |
| ------------ | --------------------------- | -------------------------------------------------------- |
| id           | uuid PK                     | unique (`household_id`, `id`)                            |
| household_id | uuid → household            | the managing household                                   |
| user_id      | uuid null unique → app_user | the linked user; `ON DELETE SET NULL` (the person stays) |
| display_name | text                        |                                                          |
| created_by   | uuid null → app_user        | `ON DELETE SET NULL`                                     |
| created_at   | timestamptz                 |                                                          |

Every user gets a person in their private household on sign-up. Persons without an account (a child, a partner who does not use the app) can be created in any household.

### exemption_allowance

Reference data, not tenant data: `tax_year` (int PK), `single_cents`, `joint_cents`. Seeded by a migration: up to 2022 `80100` / `160200`, from 2023 `100000` / `200000`. A missing year uses the latest earlier row.

### exemption_year

| Column       | Type             | Note                                                                 |
| ------------ | ---------------- | -------------------------------------------------------------------- |
| id           | uuid PK          | unique (`household_id`, `id`) and (`household_id`, `id`, `tax_year`) |
| household_id | uuid → household | managing household                                                   |
| tax_year     | int              |                                                                      |
| mode         | text             | `single` / `joint`                                                   |
| rolled_over  | boolean          | orders were carried over into the next year                          |
| created_at   | timestamptz      |                                                                      |

No unique (`household_id`, `tax_year`): a household can manage several holder sets in one year. The allowance is `single_cents` or `joint_cents` of `exemption_allowance` for `tax_year`, by `mode`.

### exemption_holder

| Column            | Type      | Note                                                                                   |
| ----------------- | --------- | -------------------------------------------------------------------------------------- |
| household_id      | uuid      |                                                                                        |
| exemption_year_id | uuid      | FK (`household_id`, `exemption_year_id`, `tax_year`) → exemption_year                  |
| person_id         | uuid      | FK (`household_id`, `person_id`) → person                                              |
| tax_year          | int       | copied from the year, kept equal by the composite key                                  |
| user_id           | uuid null | copied from the person (`ON UPDATE CASCADE` through (`person_id`, `user_id`) → person) |

PK (`exemption_year_id`, `person_id`). Unique (`person_id`, `tax_year`): a person has one allowance per year. Unique (`user_id`, `tax_year`) where `user_id` is not null: also across households. A deferred constraint trigger checks `single` ⇒ exactly 1 holder, `joint` ⇒ exactly 2.

### exemption_order

| Column            | Type      | Note                                                              |
| ----------------- | --------- | ----------------------------------------------------------------- |
| id                | uuid PK   | unique (`household_id`, `id`)                                     |
| household_id      | uuid      |                                                                   |
| exemption_year_id | uuid      | FK (`household_id`, `exemption_year_id`) → exemption_year         |
| bank_key          | text null | catalogue bank                                                    |
| bank_name         | text null | own bank; `CHECK (bank_key IS NOT NULL OR bank_name IS NOT NULL)` |
| amount_cents      | bigint    | ≥ 0                                                               |

Unique index (`exemption_year_id`, `coalesce(bank_key, lower(bank_name))`): a bank only once per year. The sum of the orders of a year must not exceed its allowance (checked in the service). An order references a **bank**, legally correct because orders are per bank; the B12 picker lists the banks of the household's accounts plus “Other bank”.

### exemption_usage

| Column       | Type                 | Note                                                       |
| ------------ | -------------------- | ---------------------------------------------------------- |
| id           | uuid PK              | from the device                                            |
| household_id | uuid                 |                                                            |
| order_id     | uuid                 | FK (`household_id`, `order_id`) → exemption_order          |
| amount_cents | bigint               | > 0                                                        |
| usage_date   | date                 |                                                            |
| note         | text                 | at most 140 characters                                     |
| account_id   | uuid null            | informational; FK (`household_id`, `account_id`) → account |
| created_by   | uuid null → app_user | `ON DELETE SET NULL`                                       |
| created_at   | timestamptz          |                                                            |

The groundwork's `exemption_year_id` on the usage is dropped (it was redundant with `order_id` and could disagree).

### Proposed defaults for open E2 questions

Until the owner decides, the implementation follows these defaults from the review:

1. Who edits an exemption year: users linked to a holder, plus admins of the managing household; everyone else sees it read-only where `share_exemption` is on.
2. Switching single → joint mid-year: B15 merges both single years into one joint year; orders at the same bank are summed after a confirmation.
3. Separation or death mid-year: no mid-year split; the rollover into the next year forces the choice “split into two single years”.
4. A joint year has only joint orders; individual orders under joint assessment are out of scope.
5. Usages are not split per person within a joint year.
6. Children: allowed as persons without an account, single mode only; _NV-Bescheinigung_ out of scope.
7. Exemption data lives in the managing household and appears elsewhere only through `share_exemption`; never duplicated.
8. Account deletion or leaving: the person stays with `user_id = null`.
9. `exemption80` goes to users linked to the holders only.
10. Prototype data (exemption per household) maps to the person of the household's creator.

## Household isolation

Composite foreign keys (each parent has a unique key on (`household_id`, `id`)):

| Child            | Columns                                           | Parent          |
| ---------------- | ------------------------------------------------- | --------------- |
| goal             | (`household_id`, `account_id`)                    | account         |
| goal_cycle       | (`household_id`, `goal_id`)                       | goal            |
| rate             | (`household_id`, `goal_id`)                       | goal            |
| booking          | (`household_id`, `goal_id`)                       | goal            |
| booking          | (`household_id`, `rate_id`)                       | rate            |
| exemption_holder | (`household_id`, `exemption_year_id`, `tax_year`) | exemption_year  |
| exemption_holder | (`household_id`, `person_id`)                     | person          |
| exemption_order  | (`household_id`, `exemption_year_id`)             | exemption_year  |
| exemption_usage  | (`household_id`, `order_id`)                      | exemption_order |
| exemption_usage  | (`household_id`, `account_id`)                    | account         |

Plain foreign keys to `household(id)`: `account`, `goal`, `goal_cycle`, `rate`, `booking`, `person`, `exemption_year`, `exemption_order`, `exemption_usage`, `household_member`, `household_invitation`, `bank_logo`, `notification`.

## Derived values (not stored)

| Value                          | Calculation                                                                                     |
| ------------------------------ | ----------------------------------------------------------------------------------------------- |
| Saved amount of a goal         | sum `in` − sum `out` of the bookings with `goal.cycle`                                          |
| Progress                       | saved / target, clamped to 0–100 %                                                              |
| Total balance                  | sum of `balance_cents` of the household's accounts                                              |
| Oldest balance                 | smallest `balance_updated_at` of the accounts                                                   |
| Next date of a savings rate    | from `start_date`, `rhythm`, `last_run_on`; month ends clamp to the last day (31st → 30th/28th) |
| Exemption used                 | sum of the usages per order or per year                                                         |
| Allowance of an exemption year | `exemption_allowance` of `tax_year`, by `mode`                                                  |
| Invitation status              | from `revoked_at`, `accepted_at`, `expires_at`                                                  |

## Background jobs (pg-boss)

| Job                        | When                                     | What                                                                                                             |
| -------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `rates.run`                | daily 06:00 (Europe/Berlin) and on start | book due dates of all active savings rates, catch up missed ones; check the end rule (goal reached, date, count) |
| `notify.rate-reminder`     | daily                                    | “Savings rate tomorrow” according to `lead`                                                                      |
| `notify.goal-due`          | daily                                    | due date according to `lead`                                                                                     |
| `notify.account-attention` | daily                                    | accounts with a balance older than 30 days (and not ignored)                                                     |
| `goals.restart`            | on payout                                | close the cycle, write `goal_cycle`, `cycle + 1`, move the due date on                                           |
| `cleanup.security`         | hourly                                   | delete expired sessions, pre-sessions, reset tokens, rate-limit windows; audit events older than the retention   |

## From the prototype to the seed

The prototype's demo data (German) is the source for the seed; the seed itself comes with the API in a later pull request.

1. Map prototype IDs (`g_kfz`, `acc_ing`, `tx_…`) to UUIDs with a fixed mapping (UUIDv5 of the old ID) kept in `packages/shared`, so E2E tests have stable paths.
2. Euro amounts × 100 → cents (`Math.round`).
3. Timestamps (ms) → `timestamptz`; relative dates are shifted to the test time when seeding.
4. `prefs` → `user_preferences`, `shares` → `share_*`, `history` → `goal_cycle`, account types as above; the private household “Privat” → `name = null`.
5. Invitation `status` → timestamps (`expired` → `expires_at` in the past); tokens are stored hashed, a test API returns the plain token once.
6. Notifications `title` / `body` → `kind` + `params`.
7. Exemption years of the household → years of the creator's person (single).
8. Demo data per language (`SEED_LANG=en` maps the German demo names to English). Demo passwords must pass the password policy (12+ characters, not on the common-password list).
