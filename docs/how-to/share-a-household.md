# Share a household

In a shared household several people see the same savings goals, savings rates and accounts. This guide shows how to create one, invite people, and decide what they may see and change. Why it works this way: [Households, roles and sharing](../explanation/households-and-sharing.md).

Your private household stays yours. It cannot be shared, and nothing moves from it into a shared one.

All steps start on the page **Household**: on a phone under **More**, on a computer in the sidebar. It always shows the household that is active. You need a connection.

## Create a household

1. Open **Household** and choose **More actions** → **Create household**.
2. Enter a name, for example `Family`, and choose **Create household**.

You are now its **Manager**, and it is the active household. It is empty: add accounts and savings goals as in your private one. With **Switch household** you go back and forth.

## Invite somebody

Only managers can invite.

1. Open **Household** and choose **More actions** → **Invite person**.
2. Choose how: **By email** or **By link**. If this FinTrack cannot send mail, there is only the link.
3. Turn on **Can edit** if the person may change things. Off means **View only**. You can change it later.
4. Finish:
   - **By email**: enter the address and choose **Send invitation**. Only an account with exactly this address can accept.
   - **By link**: choose **Create link**, then **Copy link**, and send it to the person. The link is shown only now. Whoever has it can accept it, but only once. Send it in a way you trust.

An invitation is valid for 7 days.

The person needs an account in FinTrack. In most cases an invitation to a household does not create one; the sheet says so then, before you send the invitation and next to the finished link. Somebody without an account first needs an invitation to FinTrack itself, from the person who runs it (under **Administration** → **Sign-up**; [how they do that](self-hosting/password-reset-without-mail.md#invite-a-new-user)). Only if this FinTrack lets anyone sign up, or allows it for household invitations ([setting](self-hosting/configuration.md#registration)), can they create the account right from your invitation.

## Accept an invitation

1. Open the link. It shows who invites you, to which household, and what you may do there.
2. Sign in if you are asked to, and choose **Join household**.

The household is now your active one.

## Renew or withdraw an invitation

Under **Invitations** a manager sees the open and the expired ones. Tap one:

- **Renew link** makes a new link for 7 more days. The old one stops working. Use it also if you lost the link, because FinTrack cannot show it again.
- **Send again** does the same for an invitation by mail.
- **Revoke** ends the invitation.

If the manager who sent an invitation leaves the household or is no longer a manager, their open invitations end as well.

## Choose the time zone

The time zone decides which day is today in the household: when savings rates are booked, when reminders come and which month the overview shows. It is Berlin until you change it. Your private household has one too.

1. Open **Household** and choose **Time zone** under **General**. Only managers can change it.
2. Search for a place, or choose a region and a place in it.
3. Choose **Save time zone**.

What is already booked stays as it is. No deposit is booked twice, and none is left out: a deposit that is due comes the next time it is 06:00 there. The tax exemption keeps the German calendar.

If your phone or computer is in another time zone than the household, the forms for savings rates and transactions say which day counts.

## Decide what a member may do

Tap a person under **Members** and switch **Can edit**. It applies at once.

| In the areas that are shared                  | View only              | Can edit               | Manager |
| --------------------------------------------- | ---------------------- | ---------------------- | ------- |
| see savings goals, savings rates and balances | yes                    | yes                    | yes     |
| deposit, withdraw, change savings goals       | no                     | yes                    | yes     |
| add, change and end savings rates             | no                     | yes                    | yes     |
| change the balance of an account              | only their own account | yes                    | yes     |
| add an account                                | no                     | yes                    | yes     |
| edit or delete an account                     | only their own account | only their own account | yes     |
| invite, remove, share, rename, dissolve       | no                     | no                     | yes     |
| upload and remove bank logos                  | no                     | no                     | yes     |

A person’s own account is one that they added themselves.

## Decide which areas are shared

Under **Sharing** a manager has four switches: **Savings goals**, **Savings rates**, **Balances** and **Tax exemption**. In a new household all four are on. A change applies at once.

- An area that is off disappears for members who are not managers. Managers still see it.
- **Tax exemption** is different: off hides it for everyone, also for managers. On shows only what members have [shared themselves](manage-tax-exemption.md#show-it-in-a-shared-household).
- A new savings goal needs an account. With **Balances** off, a member who can edit can still change savings goals, but not create one.

## Use your own bank logos

FinTrack comes without logos of banks and shows their initials. A manager can upload a logo for a bank, and all members of the household see it. In your private household you can do this yourself.

1. Open **Settings** → **Banks & logos** and choose the bank.
2. Choose **Upload logo** and a PNG, JPEG or WebP file of at most 2 MB. Upload only an image you may use.

**Replace logo** and **Remove own logo** are in the same place. Without a connection you see the initials. A bank that you entered by name has no logo.

## Hand over the household

A household always needs a manager. To hand it over:

1. Tap the other person under **Members** and choose **Make manager**. There are now two managers.
2. Tap yourself, choose **Make member** and confirm. Or leave the household.

If you are the only manager, step 2 is refused with “Make someone else a manager first.”

## Remove somebody

Tap the person under **Members** and choose **Remove member**. They no longer see the household. What they entered stays, their accounts too, but without an owner. A tax exemption they shared here is no longer shown.

## Leave

Open **Household** and choose **More actions** → **Leave household**.

- To come back you need a new invitation.
- Your accounts stay in the household without an owner. That does not change if you come back.
- Savings rates keep running.
- The others no longer see a tax exemption that you shared.
- If you are the last member, the household and all its data are deleted for good.

## Dissolve the household

A manager chooses **More actions** → **Dissolve household**. This deletes the household with everything in it, for all members. It cannot be undone. If only you want to go, leave instead.
