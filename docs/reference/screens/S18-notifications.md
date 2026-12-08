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

- Kinds: reminder before a savings rate, savings rate booked, goal coming due, goal reached, exemption 80 % used, activity in the household, check balance.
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

Pane 0.1.0: `pn-nav-bar mode="inline"`, `button[pnButton]` (“Mark all as read”), `pn-list` / `pn-list-row`, `pn-badge`, `pn-empty-state`.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Notifications
- Button: Mark all as read (plain)
- Row: Unread: Check balance “Tagesgeld“ has not been updated for 30 days. Enter the current balance. 08:46 · Privat New
- Row: Unread: Savings rate tomorrow Tomorrow €250.00 will be paid into “Kaution neue Wohnung“. 08:46 · Wir zwei New
- Row: Unread: Savings rate tomorrow Tomorrow €200.00 will be paid into “Urlaub Portugal“. 08:46 · Privat New
- Row: Tax exemption Your order with ING is 82% used. 09:46 · Privat
