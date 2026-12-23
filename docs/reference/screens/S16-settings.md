# S16 · Settings

Source: screen catalogue → S16 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| Route (proposal) | `/settings`                                                                                                         |
| Navigation       | Phone: More → Settings. Desktop: sidebar “App → Settings”, the start of the navigation there: large title, no Back. |

## Purpose

Appearance, language and app options.

## Layout

- “Appearance”: `pn-segmented` System / Light / Dark with a hint.
- “Colours”: `pn-appearance-settings` – accent colour (Petrol, Blue, Violet, Berry) and “Softer chart colours”; it already contains the palette switch, so there is no separate `pn-palette-switch`.
- “Language”: `pn-segmented` Deutsch / English, each option with its `lang`; footer “On first start, the device language is used.”
- “App”: Install app, Notifications, Banks & logos.
- “About”: version and a link to the source code of the running version (AGPL section 13, [ADR 0009](../../adr/0009-license-agpl.md); URL from `GET /api/config` → `sourceUrl`).
  - Note (2026-12-08): “About” also links the licence texts the web app serves – `/licenses/3rdpartylicenses.txt` (npm packages in the bundle) and `/licenses/lucide.txt` (FinTrack's icons); see `NOTICE`. Built with the settings slice. Since 2026-12-23 also `/licenses/fintrack.txt` (FinTrack itself) and `/licenses/geist.txt` (the Geist typeface). The image adds all of them except `lucide.txt`, so `ng serve` does not have them.

## Actions

- Language → `LanguageService` switches Transloco and `PnI18n.setLang()` together, immediately and without a reload; saved to `user_preferences.language_code` (offline: on the device only)
- Install app → B28
- Notifications → S19
- Banks & logos → S17

## Rules

- Theme, accent and palette are account settings in `user_preferences`, synced and cached on the device for the first paint ([ADR 0003](../../adr/0003-theme-and-accent-as-account-setting.md)). An inline script in `index.html`, hashed by `autoCsp`, sets `data-theme`, `data-accent` and `data-palette` on `<html>` before the body renders; then the FinTrack `ThemeService` takes over and keeps “System” in sync (Pane has no `prefers-color-scheme` rule). Palette values are Pane's: `standard` / `soft`. `pn-appearance-settings` only acts while it is rendered.
- Language: `PnI18n.setLang()` sets `<html lang>`, Pane’s texts and formats; setting `<html lang>` by hand does not update Pane. Language is a user setting with a device fallback.
- Changed offline: theme, accent and language apply on the device only; no deferred server write.

## Data

- `PATCH /api/me/preferences` (theme, accent, palette, language)
- `GET /api/config` (source URL)

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-section-header`, `pn-nav-bar`, `pn-segmented`, `pn-appearance-settings` (includes the palette switch), `pn-list` / `pn-list-row`.

FinTrack-own: `ThemeService` (System / Light / Dark), `LanguageService`.

Language switch: `pn-segmented` with `lang` per `PnSegmentedOption` (`{ value: 'de', label: 'Deutsch', lang: 'de' }`, `{ value: 'en', label: 'English', lang: 'en' }`), so each option carries its own `lang` attribute as the brand book asks (Pane how-to “Switch the language”).

## Implementation status (first slice, auth UI)

- Built in `features/settings/settings-page.ts` (`/settings`): appearance (`pn-segmented`), colours (`pn-appearance-settings`), language (`pn-segmented` with `lang` per option), About (version, source code link, licences of FinTrack, the npm packages, the icons and the typeface).
- Section headers (2026-12-10): every section is headed by a section header of level 2, so the four sections look alike. Since Pane 0.3.0 (2026-12-15) it is Pane's `pn-section-header`, which sets a level-2 title in `title-2` (FinTrack's own one used `title-3`). The choices sit directly under their section header without `pn-field-group` (Pane brand book: selections directly under a section header need no field label); each `pn-segmented` is named after its section for screen readers (`label`), and its hint follows as a note in `ink-muted`. `pn-appearance-settings` and the About `pn-list` get no `header` of their own. The later “App” section follows the same pattern.
- Every choice applies at once and is saved with `PATCH /api/me/preferences` while online. The account language applies for the session only and never overwrites the device choice `fintrack-lang` (owner decision of 2026-12-09).
- The source code link comes from the build configuration (`core/about.ts`), not from `GET /api/config`.
- Offline a choice applies on this device for the session and is not saved to the account. Open question for the owner: CLAUDE.md says a language changed offline "stays on the device", while the account language never writes `fintrack-lang`; the slice keeps it for the session only.
- “App” has “Notifications” (bell icon, chevron), which opens [S19](S19-notification-settings.md), and above it since 2026-12-22 “Install app” (download icon, “On the home screen” or “On this computer”), which opens [B28](B28-install-app.md) at any time. That row is there only where the browser can install FinTrack and not in the installed app.
- The bell stands alone in the `pn-icon-group` of the header and opens S18; the row “Notifications” opens their settings (S19). Back on [S18](S18-notifications.md) leads here again.
- “App” also has “Banks & logos” (bank icon, chevron), which opens [S17](S17-banks-and-logos.md), for every member.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Settings
- Button: Bell (count 3)
- Segmented: System Light Dark
- Segmented: Deutsch English
- Row: Accent colour Teal
- Row: Softer chart colours Lower contrast
- Row: Install app Put on desktop
- Row: Notifications
