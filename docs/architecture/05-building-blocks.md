# 5 Building block view

![Building blocks of FinTrack](../diagrams/building-blocks.svg)

Source: [`docs/diagrams/building-blocks.d2`](../diagrams/building-blocks.d2)

## Level 1

| Building block     | Responsibility                                                                                                          | Location           |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------- | ------------------ |
| **Web app**        | Angular 22 PWA: screens, FinTrack building blocks, language and format services, theme, session handling, offline cache | `apps/web/`        |
| **API**            | NestJS 12: authentication, household guard, feature modules, jobs, export, migrations, CLI commands                     | `apps/api/`        |
| **Shared package** | `@fintrack/shared`: API types, error codes, enums, the permission policy                                                | `packages/shared/` |
| **PostgreSQL**     | All state: business data, sessions, tokens, job queue, rate-limit counters, audit log                                   | Compose service    |
| **Pane**           | External design system package                                                                                          | `node_modules`     |

## Level 2 – web app

| Block                    | Content                                                                                                                                                                                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Features                 | one folder per area: auth and setup, overview, goals, bookings, accounts, exemption, household, notifications, settings                                                                                                                             |
| FinTrack building blocks | `apps/web/src/app/building-blocks/`: amount field, section header, goal card, goal rows, goal header card, icon picker, password rules checklist, loading-delay helper, language switch, household switcher, collapsible filter bar, bank logo tile |
| Core services            | `LanguageService` (Transloco + `PnI18n.setLang()`, the device choice `fintrack-lang`), `FormatService`, `ThemeService`, session and CSRF handling, re-login dialog (E5)                                                                             |
| Service worker           | Angular service worker; per-user read cache ([ADR 0014](../adr/0014-offline-read-only.md))                                                                                                                                                          |

## Level 2 – API

| Block                          | Content                                                                                                                           |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Auth, CSRF and household guard | session lookup, CSRF and origin check, rate limits, membership and permission policy                                              |
| Feature modules                | setup and config, auth and account, households and invitations, accounts, goals, rates, bookings, exemption, notifications, banks |
| Jobs (pg-boss)                 | book savings rates, reminders, "Check balance", clean-up of sessions and tokens                                                   |
| Export                         | CSV and PDF in the user's language ([ADR 0004](../adr/0004-pdf-export-in-the-backend.md), [ADR 0016](../adr/0016-pdf-library.md)) |
| Persistence                    | TypeORM entities, household-scoped repositories, migrations                                                                       |
| CLI                            | reset link, instance admin tasks; runs in the `api` container                                                                     |
