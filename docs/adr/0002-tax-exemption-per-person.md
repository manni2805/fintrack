# 0002 – E2: Tax exemption per person, not per household

- Status: accepted
- Date: 2026-12-07
- Deciders: the owner

## Context and problem statement

A German tax exemption order (_Freistellungsauftrag_) belongs to a person, or to a jointly assessed married couple or registered partnership, and the saver's allowance (_Sparer-Pauschbetrag_) is per person: €1,000, or €2,000 jointly (until 2022: €801 / €1,602). The prototype attached the exemption to the household, which is wrong as soon as a household has more than one person or two households share people. Who holds an exemption in FinTrack?

## Considered options

1. Exemption per household (prototype)
2. Exemption per app user
3. Exemption per person (with or without an app account) or per couple

## Decision outcome

Chosen option: "per person or couple", because it matches the law and lets a household manage children or a partner without an account.

- A **person** is managed by one household (the managing household) and may be linked to one app user. Every user gets a person in their private household. Persons without an account (a child, a partner who does not use the app) can be created in any household.
- An **exemption year** has a holder set: one person (single assessment) or two persons (joint assessment). A person has at most one exemption year per tax year, across all households.
- The allowance per tax year comes from a table (`exemption_allowance`), not from code.
- Orders and usages hang off the exemption year. The data lives only in the managing household; it appears in a shared household when that household shares the exemption (`share_exemption`). It is never copied.

### Consequences

- Good: correct for single savers, couples and children; no duplicate data across households.
- Good: the allowance change of 2023 and later changes are data, not code.
- Bad: more tables and a more complex screen flow (holder picker on S09, partner choice on B15).
- Open: the screens for E2 (S09, B12–B15) are a **UI proposal pending the owner's approval**; edit rights, marriage or separation within a year and individual orders under joint assessment follow the proposed defaults in the [data model](../reference/data-model.md#tax-exemption-e2) until the owner decides.

## More information

- Data model: [`person`, `exemption_*`](../reference/data-model.md#tax-exemption-e2)
- Screens: [S09](../reference/screens/S09-tax-exemption.md), [B12](../reference/screens/B12-add-exemption-order.md)–[B15](../reference/screens/B15-assessment.md)
