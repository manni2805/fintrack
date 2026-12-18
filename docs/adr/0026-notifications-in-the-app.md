# 0026 – Notifications in the app

- Status: accepted
- Date: 2026-12-18
- Deciders: the owner (brief of the notifications API); written down by Claude Code, with the details of the implementation

## Context and problem statement

S18 lists notifications from all of a user's households behind a bell; S19 lets the user choose which arrive and how early. The data model has the table `notification` and the column `user_preferences.notifications`, but nothing made notifications, decided who gets one, or kept them right when rights change. Notifications carry names and amounts of a household, so they must follow the household permissions of [ADR 0011](0011-household-permissions-and-isolation.md) like every other read.

Which notifications are made, when and for whom; how are they kept from repeating; and what does a reader see later, after rights or memberships changed?

## Considered options

- Recipients: every member; the members who may see the area of the target at that time
- Rights: checked only when the notification is made; also at read time
- Reminders: a job per kind on its own schedule; one daily run after the savings rates run
- Repeats: a flag on the source records (“reminded on”); a dedupe key on the notification
- Text: rendered by the server and stored; `kind` + `params`, rendered by the client

## Decision outcome

**Kinds in this version** (`NOTIFICATION_KINDS` in `packages/shared`):

| Kind               | When                                                              | Made                              | Area (ADR 0011) | About (dedupe date)          |
| ------------------ | ----------------------------------------------------------------- | --------------------------------- | --------------- | ---------------------------- |
| `rateReminder`     | the next deposit of an active rate is at most `lead` days ahead   | daily run                         | goals and rates | the date of the deposit      |
| `rateExecuted`     | the savings rates run booked a deposit                            | in the transaction of the booking | goals and rates | the date of the booking      |
| `goalDue`          | a goal that is not reached is due at most `lead` days ahead       | daily run                         | goals           | the due date                 |
| `goalReached`      | a booking reached a goal                                          | in the transaction of the booking | goals           | today (Europe/Berlin)        |
| `accountAttention` | an account starts to need “Check balance” (`needsBalanceCheck()`) | daily run                         | accounts        | the day the check became due |

`householdActivity` and `exemption80` have settings already; their notifications come later, like the test notification and Web Push.

**Recipients** are the members of the household who may see the area at that moment and have the kind switched on. Savings rates need both the goals and the rates, because a rate notification names its goal and its amount. `goalReached` leaves out the user whose own write reached the goal (bookings, and creating or editing a rate, which books at once): they see B08. When the rates run reached it, everybody is told. A reminder goes to a user only when the date is at most their lead time ahead (1, 3 or 7 days).

**Rights at read time too.** `GET /api/notifications` returns only notifications whose area the reader may still see in that household, through the same policy (`canSeeNotification()` in `packages/shared`); hidden ones are not counted, cannot be marked as read one by one (404) and are left as they are by “Mark all as read”. They come back if the area is shared again. A notification belongs to a membership: the composite foreign key (`household_id`, `user_id`) → `household_member` with `ON DELETE CASCADE` deletes the user's notifications of a household in the statement that ends the membership – leaving, removal, dissolving, account deletion – and no notification can be made for a non-member. Account deletion also cascades through `user_id`.

**When they are made.** `rateExecuted` and `goalReached` are made in the transaction of the booking, under the household lock, so a refused or failed booking tells nothing. `rateReminder`, `goalDue` and `accountAttention` are made by a daily run (`NotificationsRun`) that the savings rates run starts after itself, on the same timer: at the start of the API and every day at 06:00 Europe/Berlin ([ADR 0025](0025-savings-rates-run-in-the-api-process.md)). It holds a PostgreSQL advisory lock of its own, so a second API process skips it, and does each household in its own transaction under the household lock, so it cannot race a membership that ends. A household that fails does not stop the others.

**Never twice.** Every notification has a dedupe key: kind, subject (the rate for rate kinds, the goal, the account) and the day it is about, unique per user (`uq_notification_dedupe`), written with `ON CONFLICT DO NOTHING`. A second run, a restart or two processes make nothing twice. For “Check balance” the day is when the check became due (30 days after the balance was set or “Ignore” was pressed, whichever is later), so it is told once per such time, not every day.

**Content.** `kind`, `params` (`goalName`, `accountName`, `amountCents`, `missingCents`, `date`, as they were when it was made), `target` (`{ goalId }` or `{ accountId }`) and `householdId`; no rendered text. The web app renders `notification.<kind>.*` in the reader's language. The log of the run holds counts and error names only ([ADR 0019](0019-structured-logging-without-personal-data.md)).

**Retention.** The newest 80 per user; the transaction that adds notifications deletes the older ones of the users who got one.

**Settings.** `user_preferences.notifications` stores only the keys a user chose; reading fills the others with the defaults (`rateReminder {on: true, lead: 1}`, `rateExecuted: true`, `goalDue {on: true, lead: 7}`, `goalReached`, `accountAttention`, `householdActivity`, `exemption80`: `true`, `lockScreen: noAmounts`), also for a stored value that does not fit. `PATCH /api/me/preferences` validates the object strictly (known keys only, `lead` 1, 3 or 7, no `null`) and merges it per key; a setting with a lead time is sent whole.

**Endpoints** (user level, no household in the path): `GET /api/notifications` (newest first, all households, `unreadCount`; no paging, as there are at most 80), `PATCH /api/notifications/:id` with `{ read: true }`, `POST /api/notifications/read-all`. Another user's notification answers 404. CSRF and the global rate limit apply as for the other own routes ([ADR 0017](0017-api-conventions.md)).

### Consequences

- Good: one place decides who gets a notification, and the same policy decides what is shown later; a membership that ends cannot leave notifications behind, because the database deletes them.
- Good: the reminders see the rates as the morning run left them, and repeat runs are harmless.
- Bad: names in `params` are those at creation; a renamed goal keeps its old name in older notifications. A deleted goal or account leaves its notifications, whose target then answers 404 in the app.
- Bad: when the run starts for the first time, every account that needs “Check balance” is told at once, and a member who joins later is told about checks that were due before.
- Bad: `household_id` is not null for now; the test notification of the push PR needs a migration that allows null.

## More information

- [Data model: notification, user_preferences](../reference/data-model.md#notification)
- [API: notifications](../reference/api.md#notifications-banks-operations)
- Screens [S18](../reference/screens/S18-notifications.md), [S19](../reference/screens/S19-notification-settings.md)
