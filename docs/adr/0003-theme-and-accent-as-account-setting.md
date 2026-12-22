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

- `user_preferences.theme` is `system` (default), `light` or `dark`; `accent` is one of Pane's accents (`petrol` default, `blue`, `violet`, `berry`); `palette` is `standard` (default) or `soft` – Pane's names (`PnPalette`; amended 2026-12-08, previously `default` / `soft`). They sync through `PATCH /api/me/preferences`, and `GET /api/auth/me` returns them.
- The device keeps a copy (key `fintrack-appearance`, non-sensitive). A small **inline script in `index.html`, hashed by Angular's `autoCsp`** ([ADR 0013](0013-csp-and-security-headers.md)), reads it before the body renders and sets `data-theme`, `data-accent` and `data-palette` on `<html>`; it accepts only known values and never throws. Pane has no `prefers-color-scheme` rule: the script and FinTrack's `ThemeService` resolve `system` themselves. The `ThemeService` takes over in the first app initializer (second step) and keeps `system` in sync with the operating system.
- Amended 2026-12-08: an external script would not help, because `autoCsp` turns every `<script src>` into a dynamically inserted script that does not block rendering. The inline script's hash is in `autoCsp`'s meta policy and in the header policy that `tools/web-csp.mjs` generates; `index.html` stays a static file, so the service worker's hash check is unaffected.
- Added 2026-12-22: the same script and the `ThemeService` set `<meta name="theme-color">` to Pane's page background of the theme in effect, so the bar around the page of the installed app follows the choice in FinTrack and not only the operating system. The manifest has one fixed colour, the light one: the splash screen of Android is therefore light also for a dark FinTrack.
- On sign-out the appearance and language cache stay (they are not personal data worth protecting); another user's sign-in overwrites them.
- Changed offline: applied on the device only, no deferred write ([ADR 0014](0014-offline-read-only.md)); the next online change wins.

### Consequences

- Good: the same look on every device; no flash of the wrong theme.
- Bad: a small inline script in `index.html` that repeats the service's rules, and a theme service that keeps `system` in sync with the OS.

## More information

- Screen: [S16 Settings](../reference/screens/S16-settings.md); Pane: `docs/how-to/theming.md`, `pn-appearance-settings`
