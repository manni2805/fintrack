# Households, roles and sharing

Everything you enter in FinTrack belongs to a household: accounts, savings goals, savings rates, transactions. Who is a member may see it, within the rules on this page. Who is not a member sees nothing, and does not even learn that it exists. How to set it up: [Share a household](../how-to/share-a-household.md).

## Private and shared

Every account in FinTrack starts with a private household. It is yours alone and cannot be shared, not even by mistake. For saving together you create a second household. So you never have to ask yourself which of your goals the others can see: those in the household they are in.

You can be in several households. One of them is active, and the pages show only that one. The tax exemption is the one exception: it lives in your private household and can be [shown in others](tax-exemption.md#one-person-keeps-it-others-may-look).

## Two roles and one switch

- **Manager**: runs the household. Managers invite, remove, share and rename, and may change everything in it. There can be several.
- **Member**: sees what is shared. With **Can edit** they may also change it, without it they only look.

There are no finer rights per goal or account. In a household people know each other; a few rules that everyone understands protect better than many that nobody checks. The full table is in [ADR 0011](../adr/0011-household-permissions-and-isolation.md).

There is one rule beside this: whoever adds an account is its owner and may always change it as long as balances are shared, also without **Can edit**. An owner loses this by leaving the household, and does not get it back by returning. Old rights should not come back unnoticed.

## What a sharing switch does

**Savings goals**, **Savings rates**, **Balances** and **Tax exemption** can be shared or not, for all members together. An area that is off is gone for them: no empty page, no hint.

The switches hide areas from members, not from managers. Whoever makes somebody a manager shows them everything, except a tax exemption that is not shared.

Turning a switch off does not take back what somebody has already seen. A device that is offline can go on showing it for a while ([why](offline-and-your-data.md)).

## Why an invitation does not create an account

An invitation brings somebody into a household. Whether a new person may have an account at all is decided by whoever runs the FinTrack. Otherwise every member could bring in people the operator does not know. The operator can [allow it](../how-to/self-hosting/configuration.md#registration) ([ADR 0010](../adr/0010-instance-setup-and-registration-mode.md)).

An invitation by mail belongs to one address. An invitation link belongs to whoever has it. That is why a link works once, for 7 days, and FinTrack shows it only when it is made.

## When somebody goes

What people entered belongs to the household, so it stays when they leave, are removed or delete their account. After an account is deleted, their transactions show “Deleted user”.

A household must have a manager, so the last one cannot simply leave while others remain. If their account is deleted, the member who has been there longest takes over. When the last member goes, the household is deleted.

## What the operator can see

The rules above apply inside the app. The person who runs the server can read the database, and with it every household. Use a FinTrack whose operator you trust. More: [Security of a FinTrack instance](instance-security.md).
