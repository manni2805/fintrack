# 8 Cross-cutting concepts

## Domain model

Households own accounts, savings goals (with cycles, savings rates and bookings) and own bank logos. Tax exemption data (persons, holders, years, orders, usages) is owned by the managing user's private household and can be shared read-only into shared households. Users are members of households; persons (E2) may or may not be users. Full model: [data model](../reference/data-model.md), diagram [`erm.d2`](../diagrams/erm.d2).

## Money

- Integer cents everywhere: `bigint` in PostgreSQL, `number` in TypeScript (safe up to about €90 trillion; the TypeORM column transformer `centsTransformer` converts the string TypeORM returns and checks `Number.isSafeInteger`), fields ending in `Cents`.
- No floating-point arithmetic on money; percentages and shares are computed from cents with explicit rounding.
- Input accepts `1.234,5`, `1234,50` and `1234.5` in both languages and is parsed to cents in the web app (`parseAmountToCents`, on the digits as text, at most €999,999,999.99); output is formatted only in the UI (`FormatService`, `de-DE` / `en-GB`, EUR) and in exports. Rules: [i18n](../reference/i18n.md#implementation-details).

## Internationalisation

Transloco holds FinTrack's texts as ICU messages, evaluated by FormatJS `intl-messageformat` without `eval` ([ADR 0023](../adr/0023-icu-messages-without-eval.md)); Pane's built-in texts and formats follow `PnI18n`. One `LanguageService` is the only writer of the language: it calls `transloco.setActiveLang()` and `PnI18n.setLang()` together. The API returns codes and parameters, never sentences. Details: [i18n reference](../reference/i18n.md).

## Security

Target OWASP ASVS 5.0 Level 2.

- Authentication, sessions, CSRF, one-time tokens, rate limits: [ADR 0012](../adr/0012-passwords-and-sessions.md). Every route needs a signed-in session unless it is marked public (health, config, setup, CSRF token, sign-in, second factor of a pending sign-in, sign-up, invitation preview, password reset); the order of the checks is global rate limit, session (`401`), origin and CSRF token (`403`). Per-route and per-account limits count in PostgreSQL; the global limit counts in memory ([ADR 0020](../adr/0020-client-address-and-rate-limits.md)).
- Second factor ([ADR 0024](../adr/0024-mfa-for-local-sign-in.md)): TOTP and single-use recovery codes for the sign-in with a password, mandatory with `AUTH_LOCAL_MFA=required`. It fails closed: between password and code there is only a pending sign-in, which no other endpoint takes for a user. One service completes every sign-in, so OIDC can join there later. Authenticator secrets are encrypted with a key derived from the pepper.
- Authorisation and household isolation: [ADR 0011](../adr/0011-household-permissions-and-isolation.md), enforced by two global guards that fail closed – one for paths with `:hid`, one for the short paths of single records – and by a test that walks all routes. One documented exception: tax exemption data shared into another household through `exemption_share`, read-only there; every read checks membership, share and switch again in one snapshot, and a test lists every route of the tax exemption.
- Browser hardening: [ADR 0013](../adr/0013-csp-and-security-headers.md). Styles come only from files (`style-src 'self'`): FinTrack components keep their styles in global stylesheets, because runtime-injected styles would need a nonce that conflicts with the service worker (spike and result: [ADR 0021](../adr/0021-styles-without-nonce.md)).
- Client IP for rate limits and audit: the API trusts one hop, `web`; `web` derives the address with nginx `real_ip` from `TRUSTED_PROXIES` ([ADR 0012](../adr/0012-passwords-and-sessions.md), [ADR 0020](../adr/0020-client-address-and-rate-limits.md), [§7](07-deployment.md)).
- Input: DTO whitelist validation ([ADR 0017](../adr/0017-api-conventions.md)); uploads (bank logo; later the profile photo) are limited in size while reading and in pixels before decoding, recognised by their content, drawn anew without metadata, one at a time, and never kept as they came; no SVG and no animation ([ADR 0029](../adr/0029-uploaded-images.md)).
- Output: problem+json without internals; CSV formula-injection protection; exports `no-store`.
- Secrets only from environment variables or files (`*_FILE`), never in the repository or the database.
- One-time links (app invitations, password reset): 256-bit tokens, only SHA-256 stored, carried in the URL fragment, built from `APP_URL`, single use by a conditional update in the transaction that uses them; reset links are mailed when SMTP is configured, otherwise created by the administrator through the API or with the CLI in the `api` container; household invitation links are returned once or, for e-mail invitations, only mailed ([ADR 0001](../adr/0001-optional-smtp-mail.md), [ADR 0012](../adr/0012-passwords-and-sessions.md)).
- Audit log (`audit_event`) for security events: sign-in success and failure, sign-out, password change and reset, reset links created, session revocation, invitations, role and sharing changes, member removal, household and account deletion, exports. Written so far: setup, sign-up, sign-in success and failure, sign-out, rehash, app invitation created and withdrawn, sign-up settings changed, reset link created, reset requested by mail, password reset, password change and failed change, sessions ended, household changes, member changes, household invitations (including undelivered invitation mails), set-up, change, use and reset of the second factor, account deletion and refused attempts, rate limit exceeded, exports of bookings ([data model](../reference/data-model.md#audit_event)). Meta holds addresses, link origins and counts, never tokens or e-mail addresses. The administrator of the instance reads a part of it with `GET /api/admin/audit-events`; one list of actions decides which, and nothing of households, shared data or exports is on it ([ADR 0030](../adr/0030-instance-administration.md#the-log)).

## Logging and privacy

Structured JSON logs with a request id. No personal data, amounts, notes, tokens or passwords in logs. Notifications store a kind and parameters and are rendered in the reader's language. The API renders a Web Push itself, in the detail the reader chose for the lock screen ([ADR 0031](../adr/0031-web-push.md)).

## Offline

Read-only, cache per user, at most 30 days, cleared on sign-out, session expiry and user change; no write queue; export online-only ([ADR 0014](../adr/0014-offline-read-only.md)). The app keeps the answers itself, in IndexedDB; the service worker only has the files of the app ([ADR 0028](../adr/0028-offline-cache-in-the-app.md)).

For a new feature this means:

- Every new `GET` needs a decision: on the allowlist in `core/offline/offline-endpoints.ts`, or with a reason in its spec, which fails otherwise.
- `Connectivity.online()` is false without a network **and** while FinTrack does not answer; it is all a page needs to disable a write. The page shows `ft-offline-banner`, which takes the time from `DataAge`.
- A page or service that reads calls `readAgain()`, so that it reads again when FinTrack is back.
- A read that a decision depends on carries `NO_COPY`.
- Pictures are not kept. An own bank logo gives way to the initials while FinTrack cannot be reached; `BanksService` then has no address for it.

## App files and new versions

The service worker (`ngsw-config.json`) has the files of the app, including the manifest and the icons, as one version: a page never mixes two of them. nginx lets a browser keep only files with a hash in their name; everything else (`index.html`, `ngsw.json`, `ngsw-worker.js`, the manifest, the icons) carries `no-cache`, so a browser asks each time whether it changed. `tools/check-web-proxy.mjs` checks that against the built image.

`AppUpdate` (`core/update/`) listens to the service worker from the start of the app and asks it for a new version when the app comes back to the foreground, at most once per hour. `ft-page-header` shows the message on every page of the signed-in frame ([states](../reference/screens/states.md#new-version)). A page with input outside a sheet sets `unsaved` on its header, and the message waits. Nothing but its button reloads the page.

`InstallPrompt` (`core/install/`) keeps the browser's offer to install FinTrack from the start of the app, because it may come before the sign-in and is not repeated. `Install` says whether and how this browser can install it, and the shell offers it once with [B28](../reference/screens/B28-install-app.md).

`PushDevice` (`core/push/`) turns Web Push on and off for this browser and registers it again whenever a session begins (`SessionService.begun`); `PushBrowser` below it knows the browser only, so that signing out can end the messages without waiting for anything ([ADR 0031](../adr/0031-web-push.md#in-the-web-app)). Angular's service worker shows the messages; FinTrack adds no code to it.

## Error handling

The API answers `application/problem+json` with a code from `@fintrack/shared` and parameters; the client shows field errors at the field, "Not saved" banners in sheets and toasts for actions outside sheets ([states](../reference/screens/states.md)). A 401 during input opens the re-login dialog (E5).

## Schema and version

The database schema and the code must fit exactly. The API and the admin commands compare the applied migrations with their own list before they do anything else, and refuse a database with pending or unknown migrations; the migration command refuses unknown ones ([ADR 0022](../adr/0022-container-images-and-migrations.md)).

## Jobs

pg-boss in PostgreSQL runs the daily savings-rate booking (06:00 in the household, catching up missed dates), reminders, the "Check balance" check and clean-up of expired sessions and tokens. Jobs are idempotent (unique keys per rate and date). Until pg-boss arrives, the security clean-up (expired sessions, pre-sessions, rate-limit windows) runs at start and then hourly as a timer in the API process; it is enough for the single API instance. The savings-rate booking runs the same way until then ([ADR 0025](../adr/0025-savings-rates-run-in-the-api-process.md)): at start, and daily when it is 06:00 in the time zone of the household ([ADR 0032](../adr/0032-time-zone-per-household.md)), under a PostgreSQL advisory lock so a second API process skips it, each rate in its own transaction under the lock of its household; the unique key (`rate_id`, `booking_date`) keeps a date from being booked twice. The end of the last run without a failure is kept in `job_run`. The reminders (`rateReminder`, `goalDue`, `accountAttention`) run right after it on the same timer, under an advisory lock of their own, each household in its own transaction; the unique key (user, kind, subject, day) of `notification` keeps a reminder from being made twice ([ADR 0026](../adr/0026-notifications-in-the-app.md)).

## Testing

Test first. Unit tests for domain logic; API tests for every endpoint including error codes, unauthenticated access and **access from another household**; integration tests against a real PostgreSQL with Testcontainers (no database mocks); Vitest everywhere ([ADR 0008](../adr/0008-vitest-with-swc-for-the-api.md)).

The main flows run end to end with Playwright in German and English, on a desktop and a phone, against the production images behind a TLS proxy, so that cookies, CSP, service worker and nginx are the real ones ([development](../development.md#end-to-end-tests)). A console error or CSP violation on any page fails the test ([ADR 0013](../adr/0013-csp-and-security-headers.md)), and axe checks the main pages. The API has no endpoint for tests: data comes through the public API, each test in a household of its own.

## UI and Pane

Pane components first; FinTrack-own building blocks only for app-specific composition; anything generic that Pane lacks is reported as a Pane candidate, never rebuilt silently. Every UI change gets a conformance check (`pane-conformance` skill). The screen descriptions mark FinTrack-own parts and Pane candidates.

FinTrack's own icons (savings goals and a few UI icons, derived from Lucide) are registered with Pane through `PN_ICONS` (`provideFinTrackIcons()`) and drawn by `pn-icon` like Pane's own; their names never collide with Pane's. `GOAL_ICONS` in `packages/shared` lists the icons a savings goal can have: the API checks the name, the web app has the drawing.

## Appearance

Theme (`system` / `light` / `dark`), accent and chart palette are an account setting cached on the device (E3, [ADR 0003](../adr/0003-theme-and-accent-as-account-setting.md)). The `ThemeService` applies them through Pane's attributes on `<html>` – `data-theme`, `data-accent` (absent for petrol), `data-palette` (absent for the standard palette) – and resolves `system` itself with `prefers-color-scheme`, because Pane's CSS has no such rule. The first paint comes from a small inline script in `index.html` (hashed by `autoCsp`, listed in the header policy by `tools/web-csp.mjs`) that reads the device cache (`localStorage` key `fintrack-appearance`) and sets the attributes before the body renders; `provideAppearance()` then runs the `ThemeService` as the first app initializer, which applies the same rules and follows the operating system. Choices on the device are cached at once; the account setting from the server replaces the cache (`useAccountAppearance()`, wired up with sign-in and settings).

## Diagrams

All diagrams are D2 files in [`docs/diagrams/`](../diagrams/README.md) that import Pane's `_style.d2` unchanged; `pnpm docs:diagrams` renders them with TALA and a fixed seed.

**Font (decided 2026-12-08):** the diagrams use the font built into D2, not Geist.

- D2 embeds only TTF files (`--font-regular` etc. reject other formats).
- The pinned `@manni2805/pane` (0.1.0 at the time of the decision; still true for 0.3.0) ships Geist only as variable WOFF2 (`fonts/Geist-Variable.woff2`); there are no TTF files to take from it.
- The npm package `geist` (which Pane's own repository uses for its diagrams) declares Next.js as a peer dependency and pulled Next.js into the lockfile; it was removed for that reason before this decision.
- Committing font files is not allowed.

D2's built-in font is part of the pinned, checksum-verified D2 binary, so renders are identical on Windows and Linux and need no font files in the repository or extra dependencies. When Pane ships static Geist TTF files in its package, `tools/render-diagrams.mjs` can pass them again (a Pane candidate, see [§11](11-risks.md)).
