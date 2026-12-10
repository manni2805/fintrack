# Changelog

All notable changes to FinTrack are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Entries are derived from the Conventional Commits on `develop`.

Every release section starts with **Notes for self-hosters**: database migrations, new or changed environment variables and breaking changes (each "none" if there are none). Pull requests that add a migration, change the configuration or break something add their note to `Unreleased` right away.

## [Unreleased]

### Notes for self-hosters

- **Authentication API part 2, database migration `InvitationsAndResetTokens1796900000000`:** the tables `app_invitation` and `password_reset_token` (tokens stored as SHA-256 only). Fast on any instance: both tables are new and empty.
- **CLI in the API image:** without mail, invite people with `docker compose exec api node dist/cli.js invite [--email <address>]` and create password reset links with `docker compose exec api node dist/cli.js reset-link <email>`; see `docs/how-to/self-hosting/password-reset-without-mail.md`. The CLI uses the `api` container's `APP_URL` and `DATABASE_*`; no new environment variables.
- **Authentication API, database migration `AuthFoundation1796742000000`:** the `citext` extension (trusted, so the database owner creates it) and the tables `instance_settings`, `app_user`, `user_session`, `user_preferences`, `household`, `household_member`, `audit_event` and `rate_limit_counter`. `REGISTRATION_MODE` and `HOUSEHOLD_INVITE_SIGNUP` are stored in `instance_settings` at the first start of this version; changing the variables later has no effect.
- **Changed environment variables:** `PEPPER_ID` and `PEPPER_PREVIOUS_ID` accept 1–32767 (before 1–2147483647), the range of the column that records them. The API image contains `/app/data/common-passwords.txt` (about 1,600 common passwords of 12 or more characters from SecLists, MIT); new and changed passwords on that list are refused.

- **First installable stack:** `compose.yaml` with `web`, `api`, `postgres` and a one-shot `migrate` service; follow `docs/how-to/self-hosting/install.md`. Finish the instance setup before FinTrack is reachable by others.
- **Database migrations:** the baseline migration `Baseline1796688000000` (no tables yet). The `migrate` service applies migrations before the API starts; the API refuses to start while migrations are pending. PostgreSQL 15 or newer is required; the stack ships PostgreSQL 18.
- **New environment variables** (all in `docs/reference/configuration.md`): `APP_URL` (required), `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD`, `PEPPER` (required), `PEPPER_ID`, `PEPPER_PREVIOUS`, `PEPPER_PREVIOUS_ID`, `REGISTRATION_MODE`, `HOUSEHOLD_INVITE_SIGNUP`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_TLS_MODE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `LOG_LEVEL` (api, each also as `*_FILE`); `TRUSTED_PROXIES` (web; `10.91.80.1` for a reverse proxy on the same host, too broad ranges are refused); `WEB_BIND_ADDRESS`, `WEB_PORT` (Compose). The `frontend` network uses `10.91.80.0/24`. Secrets are files in `./secrets/` (`db_password`, `pepper`, `smtp_password`). Back up `secrets/pepper`: without it no password works.
- Breaking changes: none.

### Added

- Sign-up and app invitations (ADR 0010): `POST /api/auth/register` creates an account with its private household, membership and preferences and signs it in with a new session – in registration mode `open`, or in `invite` mode with the token of an app invitation (bound invitations only for exactly the invited address); `403 REGISTRATION_CLOSED`, `404 INVITATION_INVALID`, `403 INVITATION_EMAIL_MISMATCH`, `409 EMAIL_TAKEN`. The invitation is used up in the same transaction, so a link works once even for simultaneous requests. `POST /api/invitations/preview` describes an app invitation (expiry, whether it is bound to an address – never the address – and `signupAllowed`). Sessions record the shortened user agent (at most 200 characters) and the time of the last password check.
- Password reset without mail (ADR 0001): `POST /api/auth/password/reset` sets a new password with a one-time link, uses the link up and ends every session of the account; `404 RESET_TOKEN_INVALID` for unknown, expired, used and replaced links alike. Reset links live 24 hours; a new link replaces the account's older unused one; the periodic clean-up deletes expired links.
- CLI in the API image, `node dist/cli.js <command>`: `invite [--email <address>]` prints an app invitation link, `reset-link <email>` prints a password reset link – each once, audited, never logged.
- Password change (B25): `PUT /api/auth/password` needs the current password (field error `CURRENT_PASSWORD_INCORRECT`, reported together with the policy errors of the new one), ends every other session, replaces the current one with a new cookie and CSRF token and deletes an unused reset link.
- Session list (S15): `GET /api/me/sessions` (public id, created, last seen, shortened user agent, `current`), `DELETE /api/me/sessions/:publicId` (ending the current one signs out) and `DELETE /api/me/sessions` for every other session; another user's session answers `404`.
- Preferences and profile (S15, S16, B17): `GET`/`PATCH /api/me/preferences` for active household, theme, accent, palette and language (a household the user is not a member of answers `404`), `PATCH /api/me` for the display name.
- Authentication API, part 1 (ADR 0010, ADR 0012): `GET /api/config` (`setupRequired`, `registrationMode`, `mailEnabled`), `POST /api/setup` (instance admin with private household, membership and preferences in one locked transaction; `409 SETUP_ALREADY_COMPLETED` afterwards), `GET /api/auth/csrf`, `POST /api/auth/login` (uniform `401 INVALID_CREDENTIALS`), `POST /api/auth/logout` (`Clear-Site-Data: "cache"`) and `GET /api/auth/me`; password rules 12–128 characters after NFC with the field errors `PASSWORD_TOO_SHORT`, `PASSWORD_TOO_LONG`, `PASSWORD_TOO_COMMON`; e-mail addresses trimmed, NFC and compared case-insensitively (`citext`).
- Audit log of security events (`audit_event`): setup, sign-in success and failure, sign-out, rehash on sign-in, rate limit exceeded; without passwords, hashes, tokens or e-mail addresses. Events are kept 180 days; the hourly clean-up deletes older ones.

- Docker Compose for self-hosting (`compose.yaml`) and development (`compose.dev.yaml` with PostgreSQL and Mailpit); hardened images for `api` (Node.js, non-root, without npm) and `web` (nginx-unprivileged), pinned by digest; every container non-root, read-only, without capabilities and with a health check; `.env.example` with placeholders only.
- API configuration from environment variables or `*_FILE` secrets, validated at start without printing values; pepper rotation and `HOUSEHOLD_INVITE_SIGNUP` settings (used by later features).
- TypeORM with PostgreSQL: snake_case naming, migrations only, baseline migration, `migration:run|revert|show|generate|create` scripts.
- API foundation: errors as `application/problem+json` with `code`, `params` and field `errors` (ADR 0017); DTO whitelist validation; security headers (helmet); state-changing requests need an `Origin` equal to `APP_URL` (and `Sec-Fetch-Site: same-origin` when sent); a global rate limit of 300 requests per minute per client (health check exempt); JSON logs without cookies, tokens, secrets, bodies, client addresses or error messages, with personal and financial properties masked; a warning at start for `SMTP_TLS_MODE=none`.
- Client address handling: `web` trusts `X-Forwarded-For` only from `TRUSTED_PROXIES` and passes exactly one address to the API, which trusts one hop. nginx keeps the security headers on its own errors, answers API errors as problem+json and resolves `api` at request time. Checked by `tools/check-web-proxy.mjs`, which also checks the headers.
- Web: Angular's hash-based CSP (`autoCsp`) and a header policy with `style-src 'self'` and no nonce, generated at image build by `tools/web-csp.mjs`; FinTrack components define no component styles (ADR 0021).
- OpenAPI document `docs/reference/api/openapi.json` generated from the controllers (`pnpm api:openapi`, `pnpm api:openapi:check`).
- Integration tests against PostgreSQL with Testcontainers (`pnpm test:integration`); CI jobs "Integration tests" and "Docker build", OpenAPI drift check in "Build"; Dependabot for Docker images.
- Self-hosting guides (install, configuration), configuration reference, ADRs 0018–0022.
- Web core services: `FormatService` for amounts, signed bookings, percent, dates, relative days, due texts and times in `de-DE` / `en-GB` (EUR, locale from Pane's `PnI18n`); `parseAmountToCents()` for typed amounts in both languages, without floating-point arithmetic and up to €999,999,999.99; `ThemeService` for theme (`system` / `light` / `dark`), accent and chart palette, cached on the device, with an inline script in `index.html` (hashed by `autoCsp`) that applies the cached choice before the body renders (E3); FinTrack's own icons registered with Pane (`PN_ICONS`), derived from Lucide (ISC, see `NOTICE`).
- Translations are evaluated as ICU messages (placeholders and plurals) by FormatJS `intl-messageformat` 12.2.1 behind an own Transloco transpiler, without `eval` (ADR 0023); a test checks that every message parses and that German and English use the same placeholders.
- The web image serves the licence texts of what it ships: `/licenses/3rdpartylicenses.txt` (npm packages in the bundle) and `/licenses/lucide.txt`.
- ESLint fails on component `styles`, `styleUrl` and `styleUrls` in `apps/web`, which the CSP would block (ADR 0021).
- Web building blocks (`apps/web/src/app/building-blocks/`): amount field (`ft-amount-field`, a form control in cents with messages for invalid, required, minimum and maximum), section header (`ft-section-header`), goal card (`ft-goal-card`), goal rows for the overview (`ft-goal-list`), goal header card (`ft-goal-header-card`), icon picker (`ft-icon-picker`), password rules checklist (`ft-password-rules`), loading-delay helper (`delayedLoading()`) and the globe language switch for the pages before sign-in (`ft-language-switch`); `FormatService.amountText()` for amounts in input fields.

- Web building blocks, part 2: household switcher (`ft-household-switcher`, the active household below the page title or in the sidebar header, opening B17 “Switch household”), collapsible filter bar (`ft-filter-bar`, the layout of S08's filters with the “Filters · n” disclosure) and bank logo tile (`ft-bank-logo`, the household's own logo or the bank's initials).
- The language chosen before sign-in is remembered on the device (`localStorage` key `fintrack-lang`) and used at the next start before the device language.

- Repository bootstrap: AGPL-3.0-or-later license (ADR 0009), NOTICE, line ending and editor settings, pinned Node.js version.
- Claude Code setup: `CLAUDE.md` working agreement, permission rules and format hook, project skills (`prepare-commit`, `feature-pr`, `release-start`, `release-finish`, `hotfix`, `check-pinning`, `pane-conformance`, `new-feature-tdd`, `new-migration`, `new-endpoint`, `delegate-task`) and a read-only PR reviewer agent.
- Contributing guide, development documentation for Windows and Linux, and this changelog.
- pnpm workspace (`apps/*`, `packages/*`) with exact versions, a 7-day minimum release age, disabled install scripts, ESLint, Prettier and a shared strict TypeScript configuration; scripts `lint`, `format`, `test`, `build`, `check:pinning`, `docs:diagrams`, `docs:diagrams:check` and `lint:commits`.
- Git hooks with lefthook: commitlint (Conventional Commits with a body), Prettier and ESLint on staged files, and a branch guard that rejects commits on `main` and `develop`.
- Pinning check for every `package.json` (`workspace:*` for internal packages), `packageManager`, `engines` against `.nvmrc`, GitHub Actions, Dockerfiles, Compose files and the D2 lock file; checksum-verified D2 download and diagram rendering.
- `packages/shared` (`@fintrack/shared`) with the first API error codes and the health response type.
- `apps/api`: NestJS 12 API with the global prefix `/api` and `GET /api/health`.
- `apps/web`: Angular 22 PWA shell with Pane 0.1.0, Transloco (German and English, starting in the device language) and a service worker in production builds.
- Community and GitHub files: code of conduct (Contributor Covenant 3.0), security policy with private vulnerability reporting, support page, code owners, pull request template with the Definition of Done, issue forms for bugs, feature requests and questions or private contact requests that ask reporters to remove real financial and personal data, and `docs/github-settings.md` with the repository settings and the branch ruleset.
- GitHub Actions CI for pull requests into and pushes to `develop` and `main`: pinning check, lint, commit messages, unit tests, build and diagrams, with a read-only token and actions pinned by commit SHA; shared setup action (Node from `.nvmrc`, pnpm from `packageManager`, cached store, frozen lockfile).
- Dependabot: weekly grouped updates for npm and GitHub Actions into `develop`, with a 7-day cooldown and exact versions.
- Architecture decision records 0001–0017 (`docs/adr/`): decisions E1–E6, stack and monorepo, Vitest with SWC for the API, AGPL license, instance setup and registration mode, household permissions and isolation, passwords and sessions (ASVS L2), CSP and security headers, read-only offline, the public health endpoint, API conventions, and the PDF library (pdfkit).
- Complete arc42 architecture documentation (`docs/architecture/`) with D2 diagrams for context, building blocks, deployment and three runtime scenarios (sign-in, re-login during input, offline read).
- Specification in `docs/reference/`: screen descriptions (imported from the groundwork, corrected for Pane 0.1.0, export online-only, tax exemption per person marked as a proposal), new pages for instance setup, accepting an invitation and the re-login dialog; data model with entity relationship diagram; REST API; i18n.
- Diátaxis skeleton (`docs/tutorials/`, `docs/how-to/`, `docs/reference/`, `docs/explanation/`) with the planned pages, and a documentation index in `docs/README.md`.

### Changed

- Commits are small and focused: one concern each, about 400 changed lines at most without translation files, the lockfile and generated files (`CLAUDE.md` rule 2, `CONTRIBUTING.md`); the `prepare-commit` and `delegate-task` skills and the PR reviewer check it.
- Node.js 26.13.1 → 26.14.0 (`.nvmrc`, `engines`, the `api` and `web` build images) and the `web` image from nginx 1.30.6 (stable) to 1.31.7 (mainline, see ADR 0022). Developers switch with `nvm install 26.14.0` and `nvm use 26.14.0`.
- ADRs 0003 and 0013, S16: the appearance script that runs before the body renders is an inline script hashed by `autoCsp`, not an external file (`autoCsp` loads external scripts dynamically, so they would not block rendering). The palette values are Pane's `standard` / `soft` (data model, ADR 0003).

- commitlint skips only real Dependabot commits (a `build|ci(deps)` bump header and the Dependabot sign-off as the last line) instead of every message that contains the sign-off.
- License: FinTrack is licensed under the GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`) instead of Apache-2.0, before any release. Anyone who runs a modified version for others over a network must offer them its source code.
- Repository protection: the eight CI checks (including "Integration tests" and "Docker build") are required before merging into `main` and `develop`, and GitHub only runs actions pinned by full commit SHA. The ruleset is kept in `docs/github-ruleset.json`. CodeQL code scanning (default setup) analyses every pull request, every push to `main` and `develop`, and the repository weekly.
- Diagrams are rendered with the font built into D2 instead of Geist: the published Pane package ships Geist only as a variable WOFF2 font, D2 embeds only TTF files, and no font files are committed (`docs/architecture/08-concepts.md`).
- Pane 0.2.1 instead of 0.1.0 (0.2.0 never reached npm). Pane components bring no component styles any more, so all of them work with the strict CSP (`style-src 'self'`, no nonce, ADR 0021); the web unit tests load Pane's `tokens.css` and `components.css` as the app does. The specification names the new Pane API instead of FinTrack-own interim solutions: the offline line in sheets (`PnSheetOffline`), `lang` per `pn-segmented` option for the language switch, and the currency sign of the amount field as `prefix` / `suffix` of `pn-text-field`.

### Fixed

- commitlint skips Dependabot commits whose header says "Bump" with a capital B (grouped updates across directories), as it already did for "bump".
- The amount field shows its amount in the new language after a language switch instead of keeping the old format.

### Security

- Passwords: Argon2id (64 MiB, t = 3, p = 1, 16-byte salt) with `@node-rs/argon2` 2.2.2 and the pepper as Argon2's `secret`; rehash on sign-in when the pepper or the parameters changed; a dummy hash keeps the timing of unknown addresses the same; the number of users with an unknown pepper id is logged at start.
- Sessions: 256-bit tokens stored as SHA-256 only, cookie `__Host-fintrack_session` (`HttpOnly`, `Secure`, `SameSite=Lax`), new session on sign-in and setup, 14 days idle and 30 days absolute, anonymous pre-sessions of 2 hours, hourly clean-up. Every route needs a signed-in session unless it is marked public.
- CSRF synchronizer token per session (derived from the session token with HMAC-SHA256, stored as SHA-256, compared in constant time), required in `X-CSRF-Token` on every request except `GET`, `HEAD` and `/api/health`; `OPTIONS` is no longer exempt.
- Rate limits with counters in PostgreSQL (an IPv6 address counts as its /64): new pre-sessions 30 and setup 10 per 15 minutes per address, no pre-session for a request from another site; sign-in 20 per 15 minutes per address, 5 per minute and 10 per 15 minutes per account and address (progressive, cleared by a successful sign-in, never blocking the owner at another address) and 100 per hour per account; `429 RATE_LIMITED` with `Retry-After`.
- One-time links (app invitations 7 days, password reset links 24 hours): 256-bit tokens stored as SHA-256 only, carried in the URL fragment, built from `APP_URL`, single use even for simultaneous requests; a new reset link, a password change or a reset removes the account's unused link; expired links are deleted hourly.
- A password reset ends every session of the account; a password change ends every other session and replaces the current one (new cookie and CSRF token).
- Sign-up answers `409 EMAIL_TAKEN` only to a visitor who may sign up at all (mode and invitation checked first) and after the password policy.
- No sign-up before the instance setup, in any registration mode: the first account is always the instance admin (checked again under the lock the setup takes).
- Further rate limits: sign-up 10, invitation preview 30 and password reset 10 per 15 minutes per address; password change 20 per 15 minutes per address and 5 per account (cleared on success); ending sessions 30 per 15 minutes per account.
- Audit events for sign-up, invitations and reset links created, password reset, password change (also a wrong current password) and sessions ended; never with a token or an e-mail address.

- Development only: `glob` 10.5.0 and `minimatch` 9.0.9 (through Testcontainers → archiver → archiver-utils) are replaced by `glob` 14.0.6 and `minimatch` 11.0.10 with a pnpm override (GHSA-3g3m-2fjr-6pw4, GHSA-c6wh-w8c3-cv3g, GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4). The production images never contained them.

[Unreleased]: https://github.com/manni2805/fintrack/commits/develop
