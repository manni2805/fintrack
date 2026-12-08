# 0002 – E2: Tax exemption per person, not per household

- Status: accepted
- Date: 2026-12-07
- Deciders: the owner (ownership and sharing across households added on 2026-12-08)

## Context and problem statement

A German tax exemption order (_Freistellungsauftrag_) belongs to a person, or to a jointly assessed married couple or registered partnership, and the saver's allowance (_Sparer-Pauschbetrag_) is per person: €1,000, or €2,000 jointly (until 2022: €801 / €1,602). The prototype attached the exemption to the household, which is wrong as soon as a household has more than one person or two households share people. Who holds an exemption in FinTrack?

## Considered options

1. Exemption per household (prototype)
2. Exemption per app user
3. Exemption per person (with or without an app account) or per couple

## Decision outcome

Chosen option: "per person or couple", because it matches the law and lets a household manage children or a partner without an account.

- **Ownership:** all exemption data of one holder lives in **one** household – the private household of the user who manages it (the managing user). Persons, holders, years, orders and usages share that `household_id`, so the composite foreign keys of [ADR 0011](0011-household-permissions-and-isolation.md) hold.
- A **person** belongs to that household. `person.user_id` optionally links it to an app user ("this person is that user"); the link is unique per household, not globally, so a user can appear in their own and in a partner's private household. Every user gets a person linked to themselves in their private household. Persons without an account (a child, a partner who does not use the app) are created by the managing user.
- A **holder** is one person (single assessment) or a couple (joint assessment) of two persons of the same household. The partner is a person without an account or a person linked to the partner's app user.
- An **exemption year** belongs to a holder; a person has at most one exemption year per tax year in the owning household.
- The allowance per tax year comes from a table (`exemption_allowance`, latest row with a year ≤ the tax year), not from code.
- Orders and usages hang off the exemption year. The data is never copied. Another household sees it only when the managing user shares the holder into it (`exemption_share`) **and** that household has `share_exemption` on; it is read-only there ([ADR 0011, exception](0011-household-permissions-and-isolation.md#exception-tax-exemption-shared-into-another-household)).

### Consequences

- Good: correct for single savers, couples and children; no duplicate data across households; isolation stays enforced by the database inside the owning household.
- Bad: a partner with an account cannot edit the couple's data; they read it through a shared household. How a partner confirms a link to their app user is open.
- Good: the allowance change of 2023 and later changes are data, not code.
- Bad: more tables and a more complex screen flow (holder picker on S09, partner choice on B15).
- Open: the screens for E2 (S09, B12–B15) are a **UI proposal pending the owner's approval**; marriage or separation within a year and individual orders under joint assessment follow the proposed defaults in the [data model](../reference/data-model.md#tax-exemption-e2) until the owner decides.

## More information

- Data model: [`person`, `exemption_*`](../reference/data-model.md#tax-exemption-e2)
- Screens: [S09](../reference/screens/S09-tax-exemption.md), [B12](../reference/screens/B12-add-exemption-order.md)–[B15](../reference/screens/B15-assessment.md)
