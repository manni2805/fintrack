# 0003 – E3: Theme and accent as an account setting

- Status: accepted
- Date: 2026-12-07
- Deciders: the owner

## Context and problem statement

Pane offers light and dark themes, four accent colours and a softer chart palette. The prototype kept them on the device. A user who signs in on a second device expects the same look. Where are theme and accent stored, and how is the first paint correct before the API answers?

## Considered options

1. Device only (`localStorage`)
2. Account setting in `user_preferences`, cached on the device for the first paint

## Decision outcome

Chosen option: "account setting with a device cache", because the look follows the person and the first paint still needs no request.

- `user_preferences.theme` is `system` (default), `light` or `dark`; `accent` is one of Pane's accents (`petrol` default, `blue`, `violet`, `berry`); `palette` is `default` or `soft`. They sync through `PATCH /api/me/preferences`, and `GET /api/auth/me` returns them.
- The device keeps a copy (key `fintrack-appearance`, non-sensitive). A small **external** script (no inline script, see [ADR 0013](0013-csp-and-security-headers.md)) reads it before Angular starts and sets `data-theme`, `data-accent` and `data-palette` on `<html>`. Pane has no `prefers-color-scheme` rule: FinTrack's theme service resolves `system` itself.
- On sign-out the appearance and language cache stay (they are not personal data worth protecting); another user's sign-in overwrites them.
- Changed offline: applied on the device only, no deferred write ([ADR 0014](0014-offline-read-only.md)); the next online change wins.

### Consequences

- Good: the same look on every device; no flash of the wrong theme.
- Bad: an extra script file in the web app and a theme service that keeps `system` in sync with the OS.

## More information

- Screen: [S16 Settings](../reference/screens/S16-settings.md); Pane: `docs/how-to/theming.md`, `pn-appearance-settings`
