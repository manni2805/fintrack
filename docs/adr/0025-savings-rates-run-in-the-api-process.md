# 0025 – Savings rates: the daily run in the API process, today in Europe/Berlin

- Status: accepted; today and the time of the run amended by [ADR 0032](0032-time-zone-per-household.md) (a time zone per household)
- Date: 2026-12-15
- Deciders: the owner (brief of the savings rates API); written down by Claude Code

## Context and problem statement

A savings rate books a deposit on every date of its rhythm ([data model](../reference/data-model.md#rate-savings-rate), screens B06, B07). Somebody has to book the dates without a user opening the app, catch up on dates missed while the API was down, and never book a date twice. The plan was a pg-boss job `rates.run` ([arc42 §8](../architecture/08-concepts.md)), but pg-boss is not in the stack yet. The server also needs one meaning of "today" for due dates, start dates and the day a rate ends, while users, the server and the database may sit in different time zones.

How and where does the daily run work until pg-boss arrives, and which day is today?

## Considered options

- Run: add pg-boss now; a timer in the API process like `SecurityCleanup` and `DeletedCleanup`; a separate worker container; booking only when a user opens the goal
- Today: the day in UTC; the day of the user's device; the day in one fixed time zone

## Decision outcome

**The run is a timer in the API process** (`RatesRun`), until pg-boss arrives:

- It runs once at the start of the API, which catches up on everything missed while it was down, and then every day at **06:00 Europe/Berlin**. The next 06:00 is computed with `Intl` from the planned time, so the days of 23 and 25 hours at the change to and from summer time keep the hour, and a clock that is a little behind does not run twice in one morning.
- The whole run holds a PostgreSQL **advisory lock** with a fixed key (`pg_try_advisory_lock`); a second API process that starts its run meanwhile skips it.
- Each due rate is booked in **its own transaction under the lock of its household**, like a write of a user, and is read again there. A rate that fails leaves nothing half booked, does not stop the others, and is retried by the next run. The log holds counts and error names only ([ADR 0019](0019-structured-logging-without-personal-data.md)).
- A run in which no rate failed writes its end into `job_run` (added on 2026-12-22, [ADR 0030](0030-instance-administration.md#the-status)), so the administrator can see that the savings rates are booked. That is a statement of its own after the bookings: if it fails, it is logged and the bookings stay.
- The job table keeps the row `rates.run`; it says that the job is a timer until pg-boss.

**Today is the calendar date in Europe/Berlin** (`rateToday()` in `packages/shared`), for every rule of the rates:

- A date d is booked when `last_run_on` < d ≤ today; creating and editing a rate book what is due at once, in the same transaction.
- A new or changed start date is today or later; a rate ends with `ended_at` = today.

**Booking a date** is a deposit through the same ledger as every booking (saved amount, cycles, `goalReached`), with `source = rate`, the rate and its creator. A unique index on (`rate_id`, `booking_date`), deleted bookings included, makes sure that a date is booked once even if two writes meet, and that a date whose booking the user deleted is not booked again.

**The creator of a rate** is the user in whose name its bookings are made. When the creator leaves the household or is removed, `rate.created_by` becomes null in the transaction that ends the membership, under the lock of the household: the rate keeps running, and its later bookings are made in nobody's name (“Deleted user”), like after the deletion of the account. Losing `can_edit` or the admin role changes nothing, and returning does not bring the name back.

### Consequences

- Good: no new dependency or container; the run uses the locks and the ledger of the user writes, so a run and a user editing the same goal cannot disturb each other; restarts catch up by themselves.
- Good: one day for everybody in the household, which matches the German product and the 06:00 of the specification.
- Bad: users far from Berlin see a deposit on the Berlin date (an evening deposit in America lands on the next day there). The product targets Germany; a time zone per household is a later decision.
- Bad: the run is part of the API process: a long run takes connections from the pool, and an API that is down at 06:00 books when it starts. With few rates per household this is acceptable; pg-boss replaces the timer, keeping the advisory lock or its own singleton.

## More information

- [Data model: rate, booking, background jobs](../reference/data-model.md#rate-savings-rate)
- [API: savings goals, savings rates, bookings](../reference/api.md#savings-goals-savings-rates-bookings)
- [ADR 0011](0011-household-permissions-and-isolation.md) for `rates.read` / `rates.write`, [ADR 0017](0017-api-conventions.md) for ids from the device and repeated requests
