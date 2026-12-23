# S19 · Notification settings

Source: screen catalogue → S19 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                |
| ---------------- | ---------------------------------------------- |
| Route (proposal) | `/settings/notifications`                      |
| Navigation       | Sub-page of S16 or S18; title “Notifications”. |

## Purpose

Which notifications arrive and when.

## Layout

- “Notifications on this device” with a switch, and a hint when the device does not allow them. Only if this FinTrack has Web Push.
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

Pane 0.3.0: `pn-nav-bar mode="inline"`, `pn-list` / `pn-list-row`, `pn-switch` (with `label`), `pn-select`, `pn-radio-group` (with `label`), `button[pnButton]`, `pn-banner`.

## Implementation status

- Built in `features/notifications/notification-settings-page.ts` (`/settings/notifications`, loaded when it is first opened); S16 leads there with the row “Notifications” in the section “App”, and Back leads to S16.
- Groups “Savings rates” (before the deposit, with “Remind” 1/3/7 days before; paid in), “Savings goals” (coming due, with “Remind”; reached), “Tax exemption and household” (tax exemption 80 % used; members and rights: the household activity) and “Accounts” (check balance), each a `pn-section-header` and a `pn-list`. A switch is `pn-switch` in the trailing slot of its row, named “group: row” for screen readers; the title of the row wraps on a small phone; “Remind” is a `pn-select` and shows while its reminder is on.
- The settings are read with `GET /api/me/preferences` each time the page opens. Every switch and lead time is saved at once with `PATCH /api/me/preferences`, only its key (a reminder with its lead time as a whole). A failed save turns it back and says why in a toast; the focus stays on the switch.
- Offline the switches and selects are disabled and the offline banner says why (instead of the toast on a tap that the rules above name: a disabled control cannot be tapped).
- States: skeleton after the loading delay, load problem with “Retry”.

### Web Push ([ADR 0031](../../adr/0031-web-push.md))

All of this is there only while `pushEnabled` is true in `GET /api/config`; otherwise the page is as above.

- **“Notifications on this device”** (`ft-device-notifications`) is the first list of the page. The browser asks for the permission after a tap on the switch, never before. The switch shows the wish at once; if it does not work, it goes back and a toast says “Not turned on: …” or “Not turned off: …”.
- Where the switch could do nothing, “In the app only”, “Blocked” or “Not possible” stands in its place, below the text if both do not fit side by side (`ft-long-value-row`). Title and subtitle wrap.
- At most one banner below it says what is wrong. Offline only the offline banner is there, and the switch is disabled.

| State                                                          | Row               | Banner                                                                           |
| -------------------------------------------------------------- | ----------------- | -------------------------------------------------------------------------------- |
| On, off                                                        | switch            | –                                                                                |
| The browser or the device forbids it                           | “Blocked”         | “Notifications are blocked”: allow them in the settings                          |
| iPhone or iPad outside the installed app                       | “In the app only” | “Add FinTrack to your Home Screen first”, “Show how” → [B28](B28-install-app.md) |
| The browser cannot do it, or FinTrack is not open over `https` | “Not possible”    | “Notifications are not possible here”                                            |
| Its push service is none of those FinTrack sends to            | switch, off       | “This browser is not supported”                                                  |
| On, but FinTrack could not register the device again           | switch, on        | “Notifications may not arrive” with the reason, “Try again”                      |

- The page looks again when it comes back to the foreground or the permission changes, so a permission given in the settings of the browser brings the switch back. If the switch gives way to a hint, the title gets the focus.
- **“Lock screen”**: a `pn-radio-group` with everything, without amounts (default) and only “New notification”, each option saying what it shows. Saved at once like the switches, for all devices.
- **“Send test notification”** (`pnButton` tinted) sends to all devices of the user. A toast says what came of it: sent, some devices not reached, none reached, no device has notifications turned on, or how long to wait after too many. “Reached” means that the push service took the message.
- A tap on a notification opens S18, on the test S19. An open app is not loaded again, and it stays where it is while something typed there is not saved.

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
