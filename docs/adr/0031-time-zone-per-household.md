# 0031 – A time zone per household: which day is today, and when the daily run comes

- Status: accepted; amends [ADR 0025](0025-savings-rates-run-in-the-api-process.md) (today, time of the run) and [ADR 0026](0026-notifications-in-the-app.md) (days of the reminders)
- Date: 2026-12-22
- Deciders: the owner (a time zone per household; what is booked stays; the tax exemption stays on the German calendar); the details by Claude Code

## Context and problem statement

[ADR 0025](0025-savings-rates-run-in-the-api-process.md) made Europe/Berlin the day of everybody and the daily run a timer at 06:00 there, and left a time zone per household for later. A household far from Berlin sees its deposits on the wrong day. A setting that decides which day it is can also be changed: today then goes back by a day or jumps ahead by one, across the date line even by two.

Which day is today for a household, when is it handled, and what keeps a change of the time zone from booking a date twice or leaving one out?

## Considered options

- Whose time zone: the one of each user's device; one per household
- The run: one timer per time zone; a timer that sleeps until the next 06:00 of any household; one that wakes up at every quarter of an hour; pg-boss
- What is done already: a column with the last morning of each household; the span since the timer last woke up, in memory
- After a change: book what is due at once; wait for the next morning
- Names: a fixed list in FinTrack; the list of the server; every name the server can compute with

## Decision outcome

**A household has a time zone** (`household.time_zone`, an IANA name). It is `Europe/Berlin` for every household there was and for every new one. Only an admin changes it, with `PATCH /api/households/:hid`, also in the private household; every member sees it. The right is `household.rename`, which is exactly “an admin, in any household”. The change is in the audit log like the other settings of a household, without the name.

**Today** is the calendar date in it (`todayIn()` in `packages/shared`): for due dates, the start and the end of a savings rate, the reminders, the days and dates of “Check balance”, the months of the overview, the time on an export, and the default day in forms. It is read in the transaction that uses it, for a write after the lock of the household, so a change at the same moment comes either before or after.

These do not follow it:

- **The tax exemption** stays on the calendar of Germany (`EXEMPTION_TIME_ZONE`): tax years, the day of a usage and `exemption80` are German tax law, wherever the household lives.
- **Points in time**, such as when something was created, are shown in the time zone of the reader's device.
- **The latest date of a booking** stays tomorrow in UTC ([API](../reference/api.md#principles)). It is today somewhere, and a booking made just before a move to the west must stay editable.
- **“30 days”** of “Check balance” stay 30 × 24 hours after the balance was set; only the day that is named follows the household.

**The run** stays a timer in the API process. At the start it handles every household. After that it wakes up at **every quarter of an hour**, looks which time zones the households have (one short query) and handles those whose clocks **reached 06:00** since it last woke up. When there are none, it takes no lock and logs nothing.

- Every time zone is whole quarters of an hour away from UTC, so 06:00 is hit exactly, also in Kathmandu (+5:45). A test checks that for the list of the runtime.
- It compares what the clocks show instead of computing when 06:00 will be. Days of 23 and 25 hours keep the hour, and if a change of the clocks ever skips 06:00, the morning begins right after it.
- The spans leave nothing out: a long run, a computer that slept or a database that did not answer the query makes the next span longer. What the process missed while it was down is made up for by the start.
- The advisory locks, the transaction per rate and per household and the retry by the next run stay as in ADR 0025 and ADR 0026.

**A change of the time zone** changes nothing that is booked and books nothing at once; the next 06:00 of the household does. So a slip can be put right before it books a date too early, which nobody could undo. A move that jumps over 06:00 lets the deposit of that day wait for the next morning; it is then booked with its own date.

- _To the west, today goes back:_ `last_run_on` lies after today, so nothing is due until today has passed it. The unique index on rate and date holds even if the rate is edited meanwhile.
- _To the east, today jumps ahead:_ the next run books every date after `last_run_on` up to today, in order, before it looks at the end rule.
- _Reminders:_ they are about the date of the deposit or the due date, which does not move, so the dedupe key keeps them once. “Check balance” is about a moment, whose day does depend on the time zone. Its key is therefore always the day in Europe/Berlin, as it was before; the text names the day in the household. A jump ahead can pass a reminder over: the deposit is then booked, and told as booked.

**`job_run`** keeps its meaning: up to then, every household that was due was handled and no rate failed. There may be several such times a day now. After a failure in one time zone it stays as it is until the household was handled again without one, even when others go well meanwhile. The process keeps that in memory; a new start handles everybody anyway.

**Names.** The API takes every name of the form `Region/City` or `UTC` that its runtime can compute with, and stores it as it was sent; others answer `400` with `timeZone: TIME_ZONE_UNKNOWN`. Offsets such as `+01:00` are refused, because they know no summer time. A fixed list would not do: Node.js and Chromium list `Asia/Calcutta`, others `Asia/Kolkata`. The web app offers the list of the browser, which it can compute with itself. A stored name that a later server or browser does not know counts as `Europe/Berlin` there; it is never changed, and nothing stops. That is why the database checks only the length.

**Where it is served:** in every household of `GET /api/households`, in `GET /api/households/:hid` and in the households of `GET /api/auth/me`, because the web app needs today at its start and offline.

### Consequences

- Good: a household sees its deposits, months and reminders on its own day, and the guards that were there carry the change.
- Good: nothing changes for a household in Germany.
- Bad: the timer asks the database 96 times a day. The query reads one column of a small table.
- Bad: a server and a browser with different lists may disagree about today for a name that only one of them knows. That needs a time zone that was just added or removed.
- Bad: after a move that jumps over 06:00 a deposit comes up to a day late, with the right date.

## More information

- [Data model: household, background jobs](../reference/data-model.md#household)
- [API: households](../reference/api.md#households)
- [ADR 0027](0027-tax-exemption-screens-and-first-scope.md) for the tax years
