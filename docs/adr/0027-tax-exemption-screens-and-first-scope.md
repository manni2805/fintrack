# 0027 – Tax exemption: approved screens and the scope of the first version

- Status: accepted
- Date: 2026-12-18
- Deciders: the owner, on a proposal with eight decisions and screen mock-ups

## Context and problem statement

[ADR 0002](0002-tax-exemption-per-person.md) moved the tax exemption from the household to a person or a couple, but left the screens S09 and B12–B15 and several domain rules as a proposal: how persons are added, what a partner with an own account sees, what happens when a couple switches to joint assessment mid-year, how a new tax year starts, which banks B12 offers and who gets the “80 % used” notification. Which screens and rules does the first version of E2 build?

## Considered options

1. Build the full specification at once (S09 with sections for persons and shares, carry-over sheet B31 in autumn, annual review S11 and report B16, merging two years on a switch to joint assessment, partner link confirmation).
2. A smaller first version with the same data model, and the rare or complex flows later.

## Decision outcome

Chosen option: "a smaller first version", because it covers what a saver does every year with fewer screens, and every deferred flow can be added without changing the data model.

1. **Scope of the first version:** S09, S10, S12, B12–B15, the new sheets [B32 “Add person”](../reference/screens/B32-add-person.md) and [B33 “Show in households”](../reference/screens/B33-show-in-households.md), and sharing into households. **Later:** S11 annual review, B16 annual report, the autumn hint card with the carry-over sheet B31.
2. **New tax year:** an exemption order stays valid at the bank until it is changed. An empty year of a holder whose previous year has orders offers “Take over orders from {year}”: the orders are copied with bank and amount, usage starts at 0. The next tax year can be chosen from 1 October (Europe/Berlin) of the current year.
3. **Persons** are added from the holder picker on S09 (“For”), whose last option is “Add person …” (B32, name only). Renaming and deleting go through “…” → “Edit person” while that person is selected. S09 has no section “Persons”.
4. **Partner with an own account:** in the first version every person the managing user creates is a person **without** a link to an app user; only the user's own person is linked. A partner who uses FinTrack sees the joint exemption through a shared household. A link request the partner confirms comes later.
5. **Switching to joint assessment mid-year:** refused while the partner person already has an exemption year of that tax year (`409 EXEMPTION_PARTNER_HAS_YEAR`); B15 shows why and disables “Save”. Merging two years comes later. Switching back to single assessment stays possible when the orders fit into the single allowance.
6. **Banks in B12:** first the banks of the accounts the user may see in any of their households (bank only, no account data), then the whole bank catalogue, then “Other bank”. Banks that already have an order in this year are shown disabled.
7. **“Tax exemption 80 % used”** goes to the managing user, for every holder they manage (also a child). Linked users get it once links exist (point 4).
8. **Tab “Tax exemption” in a shared household:** shown while the household's `share_exemption` is on; with nothing shared into it, an empty state says that the user can share their own from their private household. Hidden while `share_exemption` is off.

### Consequences

- Good: fewer screens on S09 (persons and shares move into two small sheets); the yearly work is one tap; the data model of ADR 0002 stays unchanged.
- Good: no flow that silently changes amounts (no automatic merge of two years).
- Bad: a couple that marries mid-year and already has two single years must delete one of them first, or start joint assessment with the next year.
- Bad: a partner with an own account cannot get the notification or edit anything until the link request exists.

## More information

- Screens: [S09](../reference/screens/S09-tax-exemption.md), [B12](../reference/screens/B12-add-exemption-order.md)–[B15](../reference/screens/B15-assessment.md), [B32](../reference/screens/B32-add-person.md), [B33](../reference/screens/B33-show-in-households.md)
- Data model: [tax exemption (E2), decided defaults](../reference/data-model.md#decided-defaults-for-e2)
- Backlog for later: S11, B16, B31 autumn card, merging two years, partner link request.
