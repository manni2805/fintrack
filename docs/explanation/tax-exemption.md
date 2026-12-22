# Tax exemption in FinTrack

German banks deduct tax from interest and dividends, unless the customer has given them an exemption order (_Freistellungsauftrag_). Such an order covers a fixed amount, and all orders of a saver together have a limit, the saver's allowance (_Sparer-Pauschbetrag_). With several banks it is easy to lose track of how the allowance is distributed. That is what this part of FinTrack is for.

It explains how FinTrack thinks, not what you should do for your taxes. How to use it: [Manage tax exemption orders](../how-to/manage-tax-exemption.md).

## An order belongs to a person or a couple

It would be simpler if a household had one allowance. But the allowance belongs to people: each person has their own, and a jointly assessed couple has one together. A flatshare of three has three. So FinTrack keeps orders per person or couple, never per household ([ADR 0002](../adr/0002-tax-exemption-per-person.md)).

The persons do not need an account in FinTrack. That way you can keep the orders of a child.

The assessment belongs to a year, not to a person for good. If you marry, the years before stay as they were.

## The limits are data

The limit has changed before and can change again. FinTrack looks it up in a table by year: €801 and €1,602 for the years from 2009, €1,000 and €2,000 from 2023. A year keeps its limit when a new one is added. The table comes with FinTrack, not from an authority: for a new limit you need an update of FinTrack. Ask your bank or an official source what applies.

## FinTrack writes down, the bank decides

There is no connection to a bank or a tax office. That is why:

- you enter yourself what a bank has used;
- nothing you do in FinTrack changes an order at the bank;
- orders do not move into a new year by themselves. You take them over with one tap and look at them once in doing so.

FinTrack refuses what cannot be right: more than the limit in total, two orders at the same bank in one year, more used than ordered.

## One person keeps it, others may look

The orders live in the private household of the person who enters them. Only this person can change them. They can show them in a shared household, for others to read.

Two switches have to be on: the person's own under **Show in households**, and the household's **Tax exemption**. The first is consent: nobody else can publish your data, not even a manager. The second lets the managers decide whether the topic has a place in this household at all, and it applies to them as well ([ADR 0011](../adr/0011-household-permissions-and-isolation.md#exception-tax-exemption-shared-into-another-household)).

The price: of a couple, only one can enter something. If both have an account, the other one sees the orders in a shared household but cannot change them. If both enter them on their own, FinTrack does not notice that they are the same orders.
