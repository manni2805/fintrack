# S18 · Notifications

Source: screen catalogue → S18 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                           |
| ---------------- | ----------------------------------------- |
| Route (proposal) | `/notifications`                          |
| Navigation       | Bell in every header; sub-page with Back. |

## Purpose

Notifications from all of the user’s households.

## Layout

- Button “Mark all as read” in the header.
- Row “n unread”, then grouped by day: title, text, time · household, badge “New” (`pn-badge tone="accent"`).

## Actions

- Notification → its target (account, goal, order) in the right household; marks it as read. A target in a household that is not active switches the active household first (online only); offline it shows “Not available offline”.
- Empty state: “Set up notifications” → S19

## Rules

- Kinds: reminder before a savings rate, savings rate booked, goal coming due, goal reached, exemption 80 % used, activity in the household, check balance, and what the administrator of the instance did with the account, or that the role of the administrator came or went (administration).
- A notification of the administration belongs to no household and cannot be turned off. It does not say who the administrator is.
- At most 80 notifications are kept per user.
- Notifications store a kind and parameters; the text is rendered on read in the reader’s current language (see [i18n](../i18n.md)).
- “Activity in the household” is shown only while the reader is a member of that household.

## Data

- `GET /api/notifications`
- `POST /api/notifications/read-all`
- `PATCH /api/notifications/:id`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Empty: “No notifications” (Z13).

## Pane components

Pane 0.3.0: `pn-nav-bar mode="inline"`, `button[pnButton]` (“Mark all as read”), `pn-list` / `pn-list-row`, `pn-badge`, `pn-empty-state`.

## Implementation status

- Built in `features/notifications/notifications-page.ts` (`/notifications`, loaded when it is first opened) with the bell on every signed-in page except S18 itself and S19. Back goes one step back in the history to the page the bell was on (the start page when S18 was opened by its address) and gives the bell the focus again; that page still knows where it was opened from, so its own Back leads there.
- `NotificationsService` (`core/notifications/`) holds the answer of `GET /api/notifications` for the bell and the page. It reads it when a page with a bell first opens after sign-in, after a household switch, when the app returns to the foreground (with the rights, at most once in five minutes) when a Web Push arrives while the app is open ([ADR 0031](../../adr/0031-web-push.md)) and after S18 changed something; there is no polling. S18 reads it again each time it opens. Sign-out clears it.
- “n unread” (“Nothing unread” at 0), then one section per day (“Today”, “Yesterday”, then the date, by the device’s local day) with `pn-section-header` and a `pn-list`. A row shows the title, the whole text and “time · household” on a line of its own (the household only when the user has more than one), and “New” (`pn-badge tone="accent"`) as its value while unread. Pane’s ListRow cuts a subtitle after two lines; the rows of S18 lift that limit, because the text is read nowhere else (Pane candidate). For the same reason their titles wrap instead of ending in “…”, which cut “Passwort-Link erstellt” on a phone of 320 px.
- Texts come from the kind and the parameters in the reader’s language (`NotificationTexts`, `notification.<kind>.title/body`); a kind or parameters the web app does not know show a neutral text. The household activity has one text per change (`notification.householdActivity.<change>`: joined, left, removed, role with the role names of S13, “Can edit” on and off); a change of the reader’s own role or “Can edit” speaks to them (“Du bist jetzt Verwalter”), and without `memberName` (the member deleted the account) it says “Eine gelöschte Person” / “A deleted person”. An unknown change or one without its new value shows the neutral text.
- The administration (`kind: admin`, `householdId: null`) has one title and text per event (`notification.admin.<event>`): password link created, second factor reset, role received, role lost. Its row has the icon `sliders` and shows only the time; screen readers also hear “Administration”. “Password link created” and “Second factor reset” open the profile ([S15](S15-profile.md)), where password, second factor and signed-in devices are; offline too, without being marked as read. “You are now the administrator” opens the administration ([S30](S30-administration.md)); if the app does not know of the role yet, it reads `GET /api/auth/me` first (a toast says if that fails, and offline that S30 is not available). “Administrator changed” and an event that this version of the app does not know lead nowhere: they are marked as read, and their rows have no chevron.
- A tap on any other marks the notification as read (`PATCH`) and opens its target: `goalId` → S03, `accountId` → S07, `orderId` → S10, otherwise S13 (also the household activity, with or without `memberId`; the page has no member route, the member sheet B22 stays a tap away). A target in another household switches it first (online only; offline the toast “Not available offline”). If the notification is gone (`404`), a toast says so and S18 stays. Back from the target returns to S18, to the row that was opened, with the focus on it.
- “Mark all read” (`pnButton` plain in the header) only while something is unread, disabled offline; afterwards the title gets the focus. A failure says why in a toast.
- States: skeleton after the loading delay, load problem with “Retry”, “Not available offline” without an answer; offline the last answer stays with the offline banner. Empty: Z13 “No notifications” with “Set up notifications” (S19).

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Notifications
- Button: Mark all as read (plain)
- Row: Unread: Check balance “Tagesgeld“ has not been updated for 30 days. Enter the current balance. 08:46 · Privat New
- Row: Unread: Savings rate tomorrow Tomorrow €250.00 will be paid into “Kaution neue Wohnung“. 08:46 · Wir zwei New
- Row: Unread: Savings rate tomorrow Tomorrow €200.00 will be paid into “Urlaub Portugal“. 08:46 · Privat New
- Row: Tax exemption Your order with ING is 82% used. 09:46 · Privat
