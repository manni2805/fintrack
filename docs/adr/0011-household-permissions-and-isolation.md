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

| Area and action                                             | Admin                  | Member with `can_edit` | Member, view only     |
| ----------------------------------------------------------- | ---------------------- | ---------------------- | --------------------- |
| Read goals and bookings                                     | ✓                      | if `share_goals`       | if `share_goals`      |
| Create, edit, delete goals and bookings                     | ✓                      | if `share_goals`       | –                     |
| Read savings rates                                          | ✓                      | if `share_rates`       | if `share_rates`      |
| Create, edit, end savings rates                             | ✓                      | if `share_rates`       | –                     |
| Read accounts and balances                                  | ✓                      | if `share_balances`    | if `share_balances`   |
| Set a balance                                               | ✓                      | if `share_balances`    | –                     |
| Create an account (the creator becomes its owner)           | ✓                      | if `share_balances`    | –                     |
| Edit or delete an account                                   | ✓                      | own accounts only      | –                     |
| Read the exemption                                          | ✓                      | if `share_exemption`   | if `share_exemption`  |
| Edit an exemption year, its orders and usages (E2 proposal) | ✓                      | if linked to a holder  | if linked to a holder |
| Own bank logos                                              | ✓                      | –                      | –                     |
| Rename, sharing switches, invitations, member permissions   | ✓                      | –                      | –                     |
| Remove a member, dissolve the household                     | ✓                      | –                      | –                     |
| Leave the household                                         | ✓ (not the last admin) | ✓                      | ✓                     |

- A `share_*` switch that is off hides the area from non-admins completely: reads answer 404, and the UI hides it.
- A visible action without permission answers **403** `FORBIDDEN`; the UI hides such actions (hidden, not disabled).
- The matrix is implemented **once** as a policy in `packages/shared` and used by the API guard and the web app.

**Isolation**

- A NestJS guard resolves the membership for `:hid` once per request. Short paths (`/api/goals/:id`) load the record with `WHERE id = $1 AND household_id = ANY($memberHouseholds)` and continue with its household.
- Data of a household the user is not a member of answers **404** `NOT_FOUND`, never 403 – no existence oracle.
- Repositories take the household id as a mandatory argument; there are no unscoped finders by id. The household id never comes from the request body.
- **Composite foreign keys** `(household_id, parent_id) → parent(household_id, id)` make the database reject cross-household references (a goal on another household's account, a booking on another household's goal, a usage on another household's order).
- **Every endpoint has a test for access from another household**: reads answer 404, writes answer 404 and change nothing.

### Consequences

- Good: two independent layers (guard and database) against cross-household access; one policy for API and UI.
- Bad: every tenant table carries `household_id`, and every parent table needs a unique key `(household_id, id)`.
- Later option: PostgreSQL row-level security with `SET LOCAL app.household_id` as a third layer.

## More information

- Data model: [composite keys](../reference/data-model.md#household-isolation), API: [permissions](../reference/api.md#permissions)
