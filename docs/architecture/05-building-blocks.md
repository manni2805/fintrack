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

| Block                    | Content                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Features                 | one folder per area: auth and setup, overview, goals, bookings, accounts, exemption, household, notifications, settings                                                                                                                                                                                                                                                                       |
| FinTrack building blocks | `apps/web/src/app/building-blocks/`: amount field, section header, goal card, goal rows, goal header card, QR code, icon picker, password rules checklist, loading-delay helper, language switch, household switcher, collapsible filter bar, bank logo tile                                                                                                                                  |
| Core services            | `LanguageService` (Transloco + `PnI18n.setLang()`, the device choice `fintrack-lang`), `FormatService`, `ThemeService`, session and CSRF handling, the steps of a sign-in with a second factor, `MfaService`, re-login dialog (E5), `HouseholdsService` (households of the user, active household, household API calls; reads the session again after changes that move the active household) |
| Household feature        | `apps/web/src/app/features/household/`: S13 and the sheets B18–B22; `HouseholdActions` (switch and create, shared by the sidebar switcher and S13), `HouseholdFeedback` (toasts for 404 "gone", 403, offline and success). What a user may do comes from the shared `canPerform()` policy ([ADR 0011](../adr/0011-household-permissions-and-isolation.md)); the API stays the authority       |
| Second factor feature    | `apps/web/src/app/features/mfa/`: the steps (password and code, authenticator app, recovery codes), used by the page A07 and the sheets B29 and B30. Secret and codes live in the step that shows them only ([ADR 0024](../adr/0024-mfa-for-local-sign-in.md))                                                                                                                                |
| Service worker           | Angular service worker; per-user read cache ([ADR 0014](../adr/0014-offline-read-only.md))                                                                                                                                                                                                                                                                                                    |

## Level 2 – API

| Block                          | Content                                                                                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth, CSRF and household guard | session lookup (lazy, once per request), session guard, CSRF and origin check, rate limits with counters in PostgreSQL, audit log; membership and permission policy with the households API |
| Feature modules                | setup and config, auth and account, households and invitations, accounts, goals, rates, bookings, exemption, notifications, banks                                                           |
| Jobs (pg-boss)                 | book savings rates, reminders, "Check balance", clean-up of sessions and tokens (until pg-boss arrives, the security clean-up is an hourly timer in the API)                                |
| Export                         | CSV and PDF in the user's language ([ADR 0004](../adr/0004-pdf-export-in-the-backend.md), [ADR 0016](../adr/0016-pdf-library.md))                                                           |
| Persistence                    | TypeORM entities, household-scoped repositories, migrations                                                                                                                                 |
| Mail                           | `MailService` with the SMTP transport (nodemailer) and the texts from `packages/shared`; disabled without `SMTP_HOST` ([ADR 0001](../adr/0001-optional-smtp-mail.md))                       |
| CLI                            | `node dist/cli.js` in the `api` container: app invitation and reset links (`invite`, `reset-link`), more admin tasks later; no HTTP, plain database connection                              |

Implemented so far in the API: `auth` (password hashing, sessions, CSRF token, sign-in and sign-out, password reset by link and password change, rate limits, security clean-up), `instance` (instance settings, `GET /api/config`, setup), `account` (sign-up, profile name, preferences, session list), `invitations` (app invitations and their preview), `cli` (admin commands), `mail` (SMTP delivery, reset and invitation mails), `common` (clock, UUIDs, tasks after the response), `audit` (security events), `identity`, `households` (permission policy from `packages/shared`, the household guard, households, members and invitations by link and e-mail with preview and accept), `http` (problem+json, security headers, origin check, global rate limit, access log) and `health`.
