# Architecture decision records

Every decision that is not obvious from the code is recorded here as an ADR in the [MADR](https://adr.github.io/madr/) format (template: [`template.md`](template.md)). ADRs are numbered and never deleted: a changed decision gets a new ADR that supersedes the old one, and the old one is marked `superseded by ADR-NNNN`.

Security decisions are taken by Claude Code to the best of current knowledge (delegated by the owner on 2026-12-07, `CLAUDE.md` rule 8); each one has an ADR and is named in the pull request that introduces it.

| ADR                                                      | Title                                                                                 | Status   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------- |
| [0001](0001-optional-smtp-mail.md)                       | E1 – Optional SMTP, no own mail server                                                | accepted |
| [0002](0002-tax-exemption-per-person.md)                 | E2 – Tax exemption per person, not per household                                      | accepted |
| [0003](0003-theme-and-accent-as-account-setting.md)      | E3 – Theme and accent as an account setting                                           | accepted |
| [0004](0004-pdf-export-in-the-backend.md)                | E4 – PDF export in the backend, export online-only                                    | accepted |
| [0005](0005-re-login-during-input.md)                    | E5 – Re-login dialog when the session expires during input                            | accepted |
| [0006](0006-assessment-sheet-save-only.md)               | E6 – Sheet B15 with "Save" only                                                       | accepted |
| [0007](0007-stack-and-monorepo.md)                       | Stack and pnpm monorepo                                                               | accepted |
| [0008](0008-vitest-with-swc-for-the-api.md)              | Vitest with unplugin-swc as the API test runner                                       | accepted |
| [0009](0009-license-agpl.md)                             | License AGPL-3.0-or-later                                                             | accepted |
| [0010](0010-instance-setup-and-registration-mode.md)     | Instance setup by the first visitor and a registration mode                           | accepted |
| [0011](0011-household-permissions-and-isolation.md)      | Household permissions and isolation                                                   | accepted |
| [0012](0012-passwords-and-sessions.md)                   | Passwords, sessions, CSRF and one-time tokens (ASVS L2)                               | accepted |
| [0013](0013-csp-and-security-headers.md)                 | Strict CSP and security headers                                                       | accepted |
| [0014](0014-offline-read-only.md)                        | Offline is read-only, with a per-user cache                                           | accepted |
| [0015](0015-public-health-endpoint.md)                   | Public, minimal `GET /api/health`                                                     | accepted |
| [0016](0016-pdf-library.md)                              | PDF library for the backend (pdfkit)                                                  | accepted |
| [0017](0017-api-conventions.md)                          | API conventions                                                                       | accepted |
| [0018](0018-configuration-from-the-environment.md)       | Configuration from the environment, validated at start                                | accepted |
| [0019](0019-structured-logging-without-personal-data.md) | Structured logging without personal data                                              | accepted |
| [0020](0020-client-address-and-rate-limits.md)           | Client address through one trusted hop, global rate limit                             | accepted |
| [0021](0021-styles-without-nonce.md)                     | `style-src 'self'` without a nonce, no component styles                               | accepted |
| [0022](0022-container-images-and-migrations.md)          | Container images, Compose stack and migrations                                        | accepted |
| [0023](0023-icu-messages-without-eval.md)                | ICU messages without eval (`intl-messageformat`)                                      | accepted |
| [0024](0024-mfa-for-local-sign-in.md)                    | MFA for local sign-in and a sign-in path open to OIDC                                 | accepted |
| [0025](0025-savings-rates-run-in-the-api-process.md)     | Savings rates: the daily run in the API process, today in Europe/Berlin               | accepted |
| [0026](0026-notifications-in-the-app.md)                 | Notifications in the app                                                              | accepted |
| [0027](0027-tax-exemption-screens-and-first-scope.md)    | Tax exemption: approved screens and the scope of the first version                    | accepted |
| [0028](0028-offline-cache-in-the-app.md)                 | The app itself keeps the answers for offline reading, in IndexedDB                    | accepted |
| [0029](0029-uploaded-images.md)                          | Uploaded images are drawn anew with sharp, within fixed limits                        | accepted |
| [0030](0030-instance-administration.md)                  | Exactly one administrator, what the role may see and do, and how it moves             | accepted |
| [0031](0031-web-push.md)                                 | Web Push: which push services, which devices, what leaves the server, the lock screen | accepted |
| [0032](0032-time-zone-per-household.md)                  | A time zone per household: which day is today, and when the run comes                 | accepted |

## Writing a new ADR

1. Copy `template.md` to `NNNN-short-title.md` with the next free number.
2. Fill in context, options, decision and consequences; keep it short.
3. Add it to the table above and link it from the arc42 section it affects ([section 9](../architecture/09-decisions.md)).
4. Commit it in the same pull request as the change it explains.
