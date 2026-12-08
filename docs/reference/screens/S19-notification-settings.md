# S19 · Notification settings

Source: screen catalogue → S19 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                |
| ---------------- | ---------------------------------------------- |
| Route (proposal) | `/settings/notifications`                      |
| Navigation       | Sub-page of S16 or S18; title “Notifications”. |

## Purpose

Which notifications arrive and when.

## Layout

- Hint when the device does not allow notifications.
- Groups “Savings rates”, “Savings goals”, “Tax exemption and household”, “Accounts”: one switch per kind, some with a lead time (“1 day before”, “7 days before”).
- “Lock screen”: Full / Without amounts (default) / Only “New notification” (`pn-radio-group` with a `label`).
- “Send test notification”.

## Actions

- Switches save immediately

## Rules

- Web Push is optional; without push only in-app notifications. Push endpoints must be `https` endpoints of known push services.
- Switches save immediately; offline they are disabled (toast `warning` if tapped).

## Data

- `PATCH /api/me/preferences` (notifications)
- `POST /api/notifications/test`, `POST/DELETE /api/push/subscription`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.2.1: `pn-nav-bar mode="inline"`, `pn-list` / `pn-list-row`, `pn-switch` (with `label`), `pn-select`, `pn-radio-group` (with `label`), `button[pnButton]`, `pn-banner`.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Notifications
- Row: Reminder before savings rates
- Label: Remind
- Field: select:select-one
- Row: Savings rate paid in
- Row: Goal due date
- Label: Remind
- Field: select:select-one
- Row: Goal reached
- Heading: Lock screen
- Label: Full With goal names and amounts
- Field: input:radio
- Label: Without amounts Goal names yes, amounts no
- Field: input:radio
- Label: Only “New notification” Content only after unlocking
- Field: input:radio
- Button: Send test notification (tinted)
