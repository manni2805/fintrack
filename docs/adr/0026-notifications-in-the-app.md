# 0026 – Notifications in the app

- Status: accepted; the days amended by [ADR 0032](0032-time-zone-per-household.md): “today” and the time of the run are those of the household, except for `exemption80` and for the dedupe date of `accountAttention`, which stay in Europe/Berlin
- Date: 2026-12-18
- Deciders: the owner (brief of the notifications API; prune, deletion, the window of “Check balance”, the catch-up and `householdActivity` on PR 57; the brief of `householdActivity`); written down by Claude Code, with the details of the implementation

## Context and problem statement

S18 lists notifications from all of a user's households behind a bell; S19 lets the user choose which arrive and how early. The data model has the table `notification` and the column `user_preferences.notifications`, but nothing made notifications, decided who gets one, or kept them right when rights change. Notifications carry names and amounts of a household, so they must follow the household permissions of [ADR 0011](0011-household-permissions-and-isolation.md) like every other read.

Which notifications are made, when and for whom; how are they kept from repeating; and what does a reader see later, after rights or memberships changed?

## Considered options

- Recipients: every member; the members who may see the area of the target at that time
- Rights: checked only when the notification is made; also at read time
- Reminders: a job per kind on its own schedule; one daily run after the savings rates run
- Repeats: a flag on the source records (“reminded on”); a dedupe key on the notification
- Household activity, repeats: the member as subject (one per member and day); a new subject per change
- Household activity, account deletion: delete what was told about the user; keep it without the name
- Text: rendered by the server and stored; `kind` + `params`, rendered by the client

## Decision outcome

**Kinds in this version** (`NOTIFICATION_KINDS` in `packages/shared`):

| Kind                | When                                                                  | Made                              | Area (ADR 0011)     | About (dedupe date)                                |
| ------------------- | --------------------------------------------------------------------- | --------------------------------- | ------------------- | -------------------------------------------------- |
| `rateReminder`      | the next deposit of an active rate is at most `lead` days ahead       | daily run                         | goals and rates     | the date of the deposit                            |
| `rateExecuted`      | the savings rates run booked deposits of a rate (one per run)         | in the transaction of the booking | goals and rates     | the date of the last booking                       |
| `goalDue`           | a goal that is not reached is due at most `lead` days ahead           | daily run                         | goals               | the due date                                       |
| `goalReached`       | a booking reached a goal                                              | in the transaction of the booking | goals               | today (Europe/Berlin)                              |
| `accountAttention`  | an account started to need “Check balance” at most 7 days ago         | daily run                         | accounts            | the day the check became due                       |
| `householdActivity` | a member joined, left or was removed, a role or “Can edit” changed    | in the transaction of the change  | none (every member) | today (Europe/Berlin); the subject is the change   |
| `exemption80`       | a change took an exemption order from below 80 % used to 80 % or more | in the transaction of the change  | tax exemption       | today (Europe/Berlin); the subject is the crossing |

**`exemption80` is now written** (tax exemption API part 2, [ADR 0027](0027-tax-exemption-screens-and-first-scope.md) point 7): when a new, edited or restored usage or a lower order amount takes an order from below 80 % used to 80 % or more (`used × 100 ≥ amount × 80`, in integers). Staying above writes nothing; dropping below and reaching 80 % again writes a new one, so every crossing is a subject of its own (a new id), like a change of a membership. It goes to the managing user, the member of the private household that holds the order, even though they made the change: the notification is the point, not news about someone else. Params: tax year, bank key or own bank name, the names of the holder's persons and the percent rounded down; target the order. Deleting an order deletes its notifications. The test notification and Web Push come later. **`householdActivity` reports memberships only** (owner decision): someone joins, leaves or is removed, or a role or “Can edit” changes; no bookings and no amounts. A choice per household between “memberships only” and “memberships and transactions” is in the owner’s backlog for the next UI update.

**The administration** (added on 2026-12-22, [ADR 0030](0030-instance-administration.md)). The kind `admin` tells a person what the administrator of the instance did with their account: `passwordLinkCreated` (somebody could now set a new password) and `secondFactorReset`. It also tells the two people concerned that the role of the administrator moved: `roleReceived` to the new one and `roleLost` to the previous one, who reads it at the next sign-in after `make-admin`. It differs from the other kinds, because it protects the account and is not about a household:

- it has no household: `householdId` is null exactly for this kind, which a check constraint enforces. No right and no membership is needed to read it, and it goes with the account;
- it cannot be turned off, so it is not in the settings (S19);
- `params` is `{ event }`, without the name of the administrator; `target` is empty;
- it is made in the transaction of the change, and every change is a subject of its own.

Whoever signs in as the person could mark it as read, so with SMTP a mail goes to the person as well. Not about the role: it opens nobody's account.

**Household activity.** It is made in the transaction of the change, under the household lock, after the change, and goes to every member who has it switched on – no area is needed (`members.read`), and only while they are a member, by the foreign key below – except the user who made the change:

- joined (a household invitation accepted, also at sign-up) → the other members;
- left, removed → the remaining members (the removed member loses the household's notifications anyway);
- role or “Can edit” changed → the other members, the member it is about included when someone else changed it; one notification per field that really changed. When the only admin deletes the account, the admin role passing to the longest-standing member is told the same way.

A household without other members makes none. `params` hold the member's display name as it is at the change, what changed and the new value; `target` is the household page (S13) with the member's id.

**Recipients** are the members of the household who may see the area at that moment and have the kind switched on. Savings rates need both the goals and the rates, because a rate notification names its goal and its amount. `goalReached` leaves out the user whose own write reached the goal (bookings, and creating or editing a rate, which books at once): they see B08. When the rates run reached it, everybody is told. A reminder goes to a user only when the date is at most their lead time ahead (1, 3 or 7 days).

**Rights at read time too.** `GET /api/notifications` returns only notifications whose area the reader may still see in that household, through the same policy (`canSeeNotification()` in `packages/shared`); hidden ones are not counted, cannot be marked as read one by one (404) and are left as they are by “Mark all as read”. They come back if the area is shared again. A notification belongs to a membership: the composite foreign key (`household_id`, `user_id`) → `household_member` with `ON DELETE CASCADE` deletes the user's notifications of a household in the statement that ends the membership – leaving, removal, dissolving, account deletion – and no notification can be made for a non-member. Account deletion also cascades through `user_id`.

**When they are made.** `rateExecuted` and `goalReached` are made in the transaction of the booking, under the household lock, so a refused or failed booking tells nothing. `rateReminder`, `goalDue` and `accountAttention` are made by a daily run (`NotificationsRun`) that the savings rates run starts after itself, on the same timer: at the start of the API and every day at 06:00 Europe/Berlin ([ADR 0025](0025-savings-rates-run-in-the-api-process.md)). It holds a PostgreSQL advisory lock of its own, so a second API process skips it, and does each household in its own transaction under the household lock, so it cannot race a membership that ends. A household that fails does not stop the others.

**Never twice.** Every notification has a dedupe key: kind, subject (the rate for rate kinds, the goal, the account) and the day it is about, unique per user (`uq_notification_dedupe`), written with `ON CONFLICT DO NOTHING`. A second run, a restart or two processes make nothing twice. For “Check balance” the day is when the check became due (30 days after the balance was set or “Ignore” was pressed, whichever is later), so it is told once per such time, not every day.

The household activity does not fit a key of member and day: a member who joins and is made admin the same day would get the second notification swallowed. So **each change is a subject of its own** – `subject_id` is a new UUID v7 per change, `about_date` the day of the change – and the key and its index stay as they are. What keeps it from coming twice is that it is told only in the transaction that makes the change, and only for what really changed: a retried “Accept” finds the invitation used (or the user a member), a repeated `PATCH` of a member finds the role and “Can edit” already set, a repeated leave or removal finds no membership; none of them changes anything, so none tells anything. Nothing runs again later that could repeat it.

**Content.** `kind`, `params` (as they were when it was made), `target` (`{ goalId }`, `{ accountId }` or `{ memberId }`) and `householdId`; no rendered text. The web app renders `notification.<kind>.title` / `.body` in the reader's language ([i18n](../reference/i18n.md)) with these params (`NotificationParams` in `packages/shared`):

| Kind                | Params                                                                                                                                                                                                            |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rateReminder`      | `goalName`, `amountCents`, `date` (of the deposit)                                                                                                                                                                |
| `rateExecuted`      | `goalName`, `amountCents` (one deposit), `date` (of the last deposit); `count` and `totalCents` only when one run booked more than one                                                                            |
| `goalDue`           | `goalName`, `date` (the due date), `missingCents` (target minus saved)                                                                                                                                            |
| `goalReached`       | `goalName`, `amountCents` (the target)                                                                                                                                                                            |
| `accountAttention`  | `accountName`, `date` (the day the balance was last set, Europe/Berlin)                                                                                                                                           |
| `householdActivity` | `change` (`joined`, `left`, `removed`, `role`, `canEdit`), `memberName` (missing once that member's account is deleted), `role` (for `role`), `canEdit` (for `canEdit`); target `{ memberId }`, `{}` once deleted |

The log of the run holds counts and error names only ([ADR 0019](0019-structured-logging-without-personal-data.md)).

**After downtime** the savings rates run catches up on every missed date, but tells **one** `rateExecuted` per rate and run, about the last date, with `count` and `totalCents`, instead of one per date.

**“Check balance” only while it is new.** `accountAttention` is made only when the check became due at most 7 days ago (Europe/Berlin). The first run after the update and a member who joins later therefore do not get a pile of old reminders; the app shows “Check balance” on the account anyway.

**Deleted accounts of users.** No notification keeps the name of a user who deleted the account. In the deletion transaction, under its locks, the `householdActivity` notifications about the user – in every household, also those the user left before – lose `memberName` and `memberId` (`forgetMember`, rows locked in id order); what was told stays, as about a “Deleted user”, like the user's bookings. Deleting them instead would make the history of the remaining members inconsistent (“joined” gone, “made admin” of somebody else still there). The deletion itself is told to the remaining members as `left` without a name and without a member to lead to, so they learn why the member list changed; the hand-over of the admin role is told as a role change of the new admin.

**Deleted goals and accounts.** Deleting a goal or an account deletes, in its transaction and under the household lock, the notifications whose subject it is or whose target leads to it; for a goal that includes those of its savings rates, which go with it (an account can only be deleted without goals). The bell never leads to something that is gone.

**Retention.** The newest 80 per user; the transaction that adds notifications deletes the older ones of the users who got one. That transaction is a write (a booking, a rate) and the older rows may be in other households, held by other transactions (their prune, “Mark all as read”, a deletion). So the prune never waits: it locks what it deletes in id order with `FOR UPDATE SKIP LOCKED`, and a row it skips goes with the next notification of the user. 80 is a bound on storage, not an exact count. Deleting the notifications of a goal or an account and “Mark all as read” lock their rows in id order too, so none of them can deadlock another.

**Settings.** `user_preferences.notifications` stores only the keys a user chose; reading fills the others with the defaults (`rateReminder {on: true, lead: 1}`, `rateExecuted: true`, `goalDue {on: true, lead: 7}`, `goalReached`, `accountAttention`, `householdActivity`, `exemption80`: `true`, `lockScreen: noAmounts`), also for a stored value that does not fit. `PATCH /api/me/preferences` validates the object strictly (known keys only, `lead` 1, 3 or 7, no `null`) and merges it per key; a setting with a lead time is sent whole.

**Endpoints** (user level, no household in the path): `GET /api/notifications` (newest first, all households, `unreadCount`; no paging, as there are at most 80), `PATCH /api/notifications/:id` with `{ read: true }`, `POST /api/notifications/read-all`. Another user's notification answers 404. CSRF and the global rate limit apply as for the other own routes ([ADR 0017](0017-api-conventions.md)).

### Consequences

- Good: one place decides who gets a notification, and the same policy decides what is shown later; a membership that ends cannot leave notifications behind, because the database deletes them.
- Good: the reminders see the rates as the morning run left them, and repeat runs are harmless.
- Bad: names in `params` are those at creation; a renamed goal keeps its old name in older notifications.
- Bad: after a catch-up, the single `rateExecuted` names only the last date; the bookings list shows each deposit.
- Bad: a check of “Check balance” that became due while the API was down for more than a week is not notified; the account still shows it.
- Good: `household_id` may be null since the kind `admin` (`AdminNotifications1797380000000`). The test notification of Web Push is not stored, so it needs no exception ([ADR 0031](0031-web-push.md)).
- Good: two changes of a member on one day both arrive, without a change of the dedupe key; only the check constraint of `kind` needed a migration (`HouseholdActivityNotifications1797310000000`).
- Bad: the dedupe key does not guard the household activity; it relies on being told only in the transaction of a real change. A future caller that tells something without changing it could repeat it.
- Bad: finding what was told about a deleted user reads `target ->> 'memberId'` without an index; with at most 80 notifications per user that is a small scan, once per account deletion.

## More information

- [Data model: notification, user_preferences](../reference/data-model.md#notification)
- [API: notifications](../reference/api.md#notifications-banks-operations)
- Screens [S18](../reference/screens/S18-notifications.md), [S19](../reference/screens/S19-notification-settings.md)
