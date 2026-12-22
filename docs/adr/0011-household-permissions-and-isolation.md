# 0011 – Household permissions and isolation

- Status: accepted
- Date: 2026-12-08
- Deciders: Claude Code (security decisions delegated by the owner on 2026-12-07); the permission defaults were confirmed by the owner on 2026-12-07

## Context and problem statement

Every business record belongs to a household (the tenant). A user is a member of a private household and possibly of shared ones, with a role and permissions. A missing check on a single endpoint leaks financial data of another household. How are permissions defined, and how is isolation enforced so that one mistake does not leak data?

## Considered options

1. Checks in each controller or service
2. A central guard plus scoped repositories, without database constraints
3. A central guard, scoped repositories and composite foreign keys in the database (optionally row-level security later)

## Decision outcome

Chosen option: "central guard, scoped repositories and composite foreign keys".

**Permission matrix** (shared household; in the private household the user is admin and everything is shared)

| Area and action                                           | Admin                                            | Member with `can_edit`            | Member, view only                 |
| --------------------------------------------------------- | ------------------------------------------------ | --------------------------------- | --------------------------------- |
| Read goals and bookings                                   | ✓                                                | if `share_goals`                  | if `share_goals`                  |
| Create, edit, delete goals and bookings                   | ✓                                                | if `share_goals`                  | –                                 |
| Read savings rates                                        | ✓                                                | if `share_rates`                  | if `share_rates`                  |
| Create, edit, end savings rates                           | ✓                                                | if `share_rates`                  | –                                 |
| Read accounts and balances                                | ✓                                                | if `share_balances`               | if `share_balances`               |
| Set a balance, “Ignore” the balance check                 | ✓                                                | if `share_balances`               | own accounts, if `share_balances` |
| Create an account (the creator becomes its owner)         | ✓                                                | if `share_balances`               | –                                 |
| Change the account itself (name, settings) or delete it   | ✓                                                | own accounts, if `share_balances` | own accounts, if `share_balances` |
| Read tax exemption data shared into this household        | if `share_exemption`                             | if `share_exemption`              | if `share_exemption`              |
| Write tax exemption data                                  | only in the owning private household (see below) | –                                 | –                                 |
| Own bank logos                                            | ✓                                                | –                                 | –                                 |
| Rename, sharing switches, invitations, member permissions | ✓                                                | –                                 | –                                 |
| Remove a member, dissolve the household                   | ✓                                                | –                                 | –                                 |
| Leave the household                                       | ✓ (not the last admin)                           | ✓                                 | ✓                                 |

- One's own holders are shared into a shared household by any of its members, also while `share_exemption` is off (`exemption.share`, [B33](../reference/screens/B33-show-in-households.md)).
- A `share_*` switch that is off hides the area from non-admins completely: reads answer 404, and the UI hides it. `share_exemption` is stricter: it also hides shared exemption data from admins (see below).
- Accounts: the account itself (name, settings, deletion) is changed by its owner or an admin; balances by the owner, an admin or members with `can_edit`.
- A visible action without permission answers **403** `FORBIDDEN`; the UI hides such actions (hidden, not disabled).
- The matrix is implemented **once** as a policy in `packages/shared` and used by the API guard and the web app.

**Isolation**

- A NestJS guard resolves the membership for `:hid` once per request. Short paths (`/api/goals/:id`) load the record with `WHERE id = $1 AND household_id = ANY($memberHouseholds)` and continue with its household.
- Data of a household the user is not a member of answers **404** `NOT_FOUND`, never 403 – no existence oracle.
- Repositories take the household id as a mandatory argument; there are no unscoped finders by id. The household id never comes from the request body.
- **Composite foreign keys** `(household_id, parent_id) → parent(household_id, id)` make the database reject cross-household references (a goal on another household's account, a booking on another household's goal, a usage on another household's order).
- **Every endpoint has a test for access from another household**: reads answer 404, writes answer 404 and change nothing.

### Exception: tax exemption shared into another household

Tax exemption data (E2, [ADR 0002](0002-tax-exemption-per-person.md)) is the one documented exception to "a record is visible only in its own household".

- Ownership: all exemption data of a holder (persons, holder, years, orders, usages) lives in **one** household, the private household of the managing user. Composite foreign keys hold within it.
- Sharing: the managing user (the admin of the owning household) shares a holder into a shared household B they are a member of by creating `exemption_share(household_id = B, holder_id, shared_by, created_at)`. Only the managing user creates or removes it; leaving or being removed from B deletes their shares into B.
- Visibility: members of B (admins included) read the holder's data **only while the share exists and B has `share_exemption` on** – the owner's consent and B's admin switch are both needed.
- Read-only: reads through B never allow writes. Writes are accepted only in the owning household; a write reached through B, or by anyone but the managing user, answers 404 and changes nothing.
- Guard rule: for a short path (`/api/exemption-years/:id`) the guard loads the record and allows a read if the user is a member of its household **or** a member of a household B with `exemption_share(B, holder)` and `B.share_exemption`; it allows a write only for the admin of the record's own household. Lists under `/api/households/:hid/…` return the household's own data plus, for a shared household, the holders shared into it while `share_exemption` is on.
- Required tests for every E2 read: visible with share and switch on; 404 without the share; 404 with the switch off; a write through B answers 404 and changes nothing (see [api.md](../reference/api.md#tax-exemption-e2)).

**Refinements with the implementation (2026-12-22)**

- **Four conditions, in the query of the request, never cached:** the user is a member of B, B is a shared household, the share (B, holder) exists, and B has `share_exemption` on. The switch counts for admins of B too. A list in a household with the switch on and nothing shared is empty; with the switch off it is 404.
- **One entrance:** `RecordAccess.require()` looks for a share only when the user is not the managing user, and only if `exemption.read` is all the route does. Every write therefore ends in the first check with 404. Lists go through `ExemptionReading`, which also limits every query to the holders shared.
- **One snapshot:** a read through a share checks the access again and reads the data in one `REPEATABLE READ` transaction. Without it, a year that moves to a holder who is not shared (a changed assessment) between the guard and the read would be shown once more.
- **What stays with the managing user:** the persons, the banks for B12, holders that are not shared into B, and in which other households a holder is shared (the `shares` paths answer 404 to readers). The `accountId` of a usage is always `null` for a reader, because it names an account of a private household. The `note` of a usage is shown.
- **Readers learn who shares a holder** (`sharedByName`, the current name of the managing user): a member of the same household, whose name they see on S13 anyway.
- **`householdId` stays the owning household.** To a reader it is an opaque id that answers 404 everywhere. A client derives from it whether it may edit: only when it is the user's own private household.
- **Shares end with the membership** in the same transaction, found by the household that owns the holder, not by `shared_by`, which can be empty. Joining again does not bring them back.
- **Sharing and unsharing are security events** in the audit log (`exemption.shared`, `exemption.unshared`; ids only), because they decide who can read the data. Only real changes are recorded. A share that ends because its managing user leaves or is removed has its own `exemption.unshared` with `meta.reason`. Shares that go with the account, the household or the holder have none: the event of the account or the household says it, and deleting a person takes only holders without years.
- **Locks:** sharing locks both households, by id, and then checks both sides again. Everything that deletes several shares locks their rows first, by household and holder ([data model](../reference/data-model.md#exemption_share)).
- A route with `:id` and `:hid` (`…/exemption-holders/:id/shares/:hid`) is checked by the `HouseholdGuard` for `:hid`; its service checks `:id` with `RecordAccess`.
- **`exemption-isolation.spec.ts` lists every route of the tax exemption** and fails for a new one without a case.

### Implementation (households API, part 1, 2026-12-10)

- The policy is `householdPermission(membership, action, context)` in `packages/shared/src/household-permissions.ts`, with the decisions `allow`, `forbid` (403) and `hide` (404). Admin-only household actions (sharing switches, dissolve, members, invitations) are forbidden in the private household; leaving is too.
- The global `HouseholdGuard` runs after the session and CSRF guards. A route with `:hid` declares its action with `@HouseholdAction(...)`; the guard loads the membership once (one query joining `household` and `household_member`) and answers 404 for a non-member or a malformed id, 403 for a forbidden action. A route with `:hid` but no declared action, or the reverse, fails closed with 500, so a new endpoint cannot skip the check.
- Writes do not trust the guard's snapshot: they lock the household row (`SELECT … FOR UPDATE`, a statement of its own) and only then read the membership again in a new statement. In READ COMMITTED a statement that waits for a lock keeps reading the other tables as of its start, so reading the membership in the locking statement could see a role that was taken away during the wait. The lock also serialises concurrent changes to members (the last-admin rule); integration tests hold the lock on a second connection and change the caller's membership during the wait.

### Implementation (accounts API, 2026-12-14)

- **Short paths** have a global guard of their own, `RecordGuard`, next to the `HouseholdGuard`. A route with `:id` and no `:hid` declares the record and the action with `@RecordAction('account', …)`. The guard finds the record in one query that joins the membership of the user, so a record of another household is like a missing one: 404, as for a malformed id. The same policy then decides; it also gets whether the user owns the record. This replaces the query with `household_id = ANY($memberHouseholds)` above, with the same effect.
- It fails closed: a short path without `@RecordAction()`, or a public one, answers 500 without reaching its handler, and so does the decorator on any other route.
- **A test walks all routes** of the API (`route-access.spec.ts`): each one has `:hid` and `@HouseholdAction()`, or `:id` and `@RecordAction()`, or is public, or is in the test's list of routes that belong to the user alone. A new endpoint that fits none of them fails the test, also if its parameter has another name.
- **Writes on short paths** follow the same steps as above: lock the household row, then read record and membership again in a new statement (`RecordAccess.requireLocked()`). If the record was deleted while the request waited, the answer is 404.
- **Ownership ends with the membership.** When a member leaves or is removed, `account.owner_id` becomes null in the same transaction; the account stays and admins look after it. Returning does not bring the ownership back, because it carries the right to edit and delete, and an old right must not come back unnoticed. Nobody can take over an account without an owner for now.
- Responses say only whether the signed-in user owns an account (`ownedByMe`), never who does.
- The `account` table has the unique key `(household_id, id)` for the composite foreign keys of the savings goals.

### Implementation (savings goals API, 2026-12-14)

- **The account of a goal belongs to the balances area.** `share_goals` and `share_balances` are separate switches. A member who may read the goals but not the accounts gets `accountId: null`, so a goal does not tell that an account exists, or which goals share one.
- **Ids of other records in bodies** answer a field error, not 404: the path is right, one value is not. `accountId: ACCOUNT_UNKNOWN` is the same for an account that does not exist, is in another household or is hidden from the user. For a hidden one this is also the answer to the account the goal has, because anything else would confirm it. A member with `can_edit` but without the accounts can therefore edit goals, but not create one or move one to another account.
- **A repeated create** after the accounts were hidden still answers with the goal, but does not compare the account, for the same reason ([ADR 0017](0017-api-conventions.md#implementation-savings-goals-api-2026-12-14)).
- **A short path can need several actions:** `@RecordAction('account', 'accounts.read', 'goals.read')` for the goals of an account. If one of them is hidden, the answer is 404, also if another one would be a 403.
- **An account with goals is not deleted** (`409 ACCOUNT_HAS_GOALS`). Its owner may not be allowed to see the goals, so the answer has neither names nor a number. That goals exist is revealed on purpose; without it the owner could not understand the refusal.
- Creating or moving a goal and deleting an account take the lock of the same household row first. The foreign key `(household_id, account_id)` without an action is the second layer.

### Implementation (account deletion, 2026-12-14)

- **The household outlives its admin.** When the account of the only admin is deleted while others remain, the longest-standing other member becomes admin (`joined_at`, then the user id) instead of the answer `409 LAST_ADMIN` that leaving gives. `can_edit` stays as it was, as when an admin makes someone admin. The last member's deletion deletes the household. Everything else is the same code as leaving.
- **Locks in one order.** The deletion locks all households of the user by id, then the user, and then reads the memberships again in a new statement. From then on no membership can begin, because it would have to refer to the locked user. If one began during the wait, the transaction starts again, since locking that household now would break the order.
- Requests that write rows of the user (sessions, preferences, accepting an invitation) lock the user first and answer `401` if the account is gone.

### Implementation (deactivated accounts, 2026-12-22)

- **Only an active admin looks after a household.** The administrator of the instance can deactivate an account ([ADR 0030](0030-instance-administration.md)); an admin who cannot sign in does not count. The rule of the last admin therefore asks: would the household have other members, but no active admin? Then leaving, being removed and becoming a member answer `409 LAST_ADMIN`. A deactivated admin can be removed or made a member by an active one.
- **Deactivating the only active admin makes the longest-standing active member an admin as well,** in the same transaction. The deactivated one stays an admin, and activating takes nothing back. If nobody else is active, nothing changes. Then nobody can join either, because the invitations are revoked. Consequence: that member now sees areas that were hidden from members.
- **Activating somebody makes them an admin where nobody active is one,** in every shared household they belong to; `can_edit` stays. The others are told, and the event has `meta.reason` `accountActivated`. So every household with an active member has an active admin. `make-admin`, which activates an account as well, does the same.
- **Deactivating revokes the open invitations the person sent,** in every shared household and in the same transaction, whether or not somebody is promoted. The person may still know a link and could come back in with a new account. The administrator is the actor in the log. Activating brings none back. A request to create or renew an invitation that was waiting for the lock of the household reads the membership only after it, and a deactivated account has none, so nothing slips in behind.
- **When an account is deleted, active members come first** in the hand-over. Only if all others are deactivated does the longest-standing of them become admin, and only if none of them is one.
- The others are told that the role passed on, with the same notification as at a deletion. Nothing says that somebody is deactivated; only the event in the log has `meta.reason` `accountDeactivated`.

### Implementation (invitations end with the admin, 2026-12-15)

- **Only admins invite, so an invitation ends when its sender is no longer an admin.** Leaving, being removed, becoming a member and deleting the account revoke the sender's open invitations into that household, by link and by e-mail, in the same transaction and under the same lock. Otherwise an admin who was removed could come back in with a link they still have.
- **An invitation belongs to whoever renewed it last,** because that admin holds the link that works. `created_by` changes with the renewal.
- Each one is recorded as `invitation.household.revoked` with `meta.reason`. Accepted, revoked and expired invitations stay as they are.

### Consequences

- Good: two independent layers (guard and database) against cross-household access; one policy for API and UI.
- Bad: the exemption exception needs its own guard branch and its own tests; it is the only place where the database cannot enforce isolation by itself (`exemption_share.holder_id` is a plain foreign key on purpose).
- Bad: every tenant table carries `household_id`, and every parent table needs a unique key `(household_id, id)`.
- Later option: PostgreSQL row-level security with `SET LOCAL app.household_id` as a third layer.

## More information

- Data model: [composite keys](../reference/data-model.md#household-isolation), API: [permissions](../reference/api.md#permissions)

### Implementation (the rights in the web app, 2026-12-15)

- **`GET /api/auth/me` answers `activeMembership`:** role, `canEdit`, `isPrivate` and the four sharing switches of the active household, or `null` without one. These are the facts the policy decides with, read with the same columns as in the guards, not a list of permissions: web app and API ask the same function. The other households keep their short entry without switches.
- **The web app asks `HouseholdsService.can()`** for tabs and areas. It does not request an area that is hidden from the user. While the switches are unknown (a switch to another household whose rights could not be read), they count as off.
- **The rights follow what the server said last:** signing in again and switching the household read `/me`; the household on S13 and the list of households bring newer values with them. A `403` or `404` of a household request reads `/me` and the households again, once for requests that were refused together. When the app comes back to the foreground it reads `/me` again, at most once in five minutes, only while signed in and online. A failure there changes nothing, and the read keeps out of the way of D02 and of running writes: an answer that a write has overtaken is dropped.
- A switch or role that an admin changes while a member has the app open is therefore noticed at the next of these moments, not at once. Nothing hidden is shown meanwhile that was not loaded before, as the API checks every request.
