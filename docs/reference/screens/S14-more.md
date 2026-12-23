# S14 · More

Source: screen catalogue → S14 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                      |
| ---------------- | -------------------------------------------------------------------- |
| Route (proposal) | `/more`                                                              |
| Navigation       | Phone only: tab “More”. On desktop the content lives in the sidebar. |

## Purpose

Collection point for profile, household and app settings.

## Layout

- Profile row (avatar with the initials, name, @username · e-mail).
- Group “Manage”: Household (`users`, with the active name as the value on the right).
- Group “App”: Settings.
- “Administration” (`sliders`) in “Manage”, below “Household”, only for the administrator of the instance ([ADR 0030](../../adr/0030-instance-administration.md)).

## Actions

- Profile → S15
- Household → S13
- Administration → [S30](S30-administration.md)
- Settings → S16

## Rules

- “Prototype” does not exist in the real app.

## Data

- `GET /api/auth/me`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-nav-bar mode="large"` (FinTrack switches it to the compact bar on scroll), `pn-list` / `pn-list-row`, `pn-avatar`.

## Implementation status (first slice, auth UI)

- Built in `features/more/more-page.ts` (`/more`) with the profile row and "Settings". It was the start page until S01 existed; the profile, settings and household pages still lead back to it.
- Offline the page works unchanged: it only links to S15 and S16, which handle offline themselves.
- "Manage" with "Household" (the active name, or the translated private name) → S13 was added with the households slice; on desktop the sidebar has the same group.
- The bell stands alone in the `pn-icon-group` beside the large title. Back on [S18](S18-notifications.md) leads here again.
- "Administration" follows the role: it comes and goes as soon as `GET /api/auth/me` says so.
- "Banks & logos" ([S17](S17-banks-and-logos.md)) is under "Settings".

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Heading: More
- Button: Bell (count 3)
- Row: DU Demo User @demo · demo@example.com
- Row: Household Private
- Row: Settings
- Row: Prototype Offline, errors, platform and demo data
