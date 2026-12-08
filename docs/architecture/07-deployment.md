# 7 Deployment view

![Deployment](../diagrams/deployment.svg)

Source: [`docs/diagrams/deployment.d2`](../diagrams/deployment.d2)

| Node / container | Role                                                                                                                                                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reverse proxy    | Run by the self-hoster (not part of FinTrack): TLS termination, forwards to `web` with `X-Forwarded-For`. Must not strip the security headers. Its addresses go into `TRUSTED_PROXIES`.                                                          |
| `web`            | Serves the PWA, sets CSP and security headers ([ADR 0013](../adr/0013-csp-and-security-headers.md)), proxies `/api` to `api` (one origin). Derives the client IP with nginx `real_ip` from `TRUSTED_PROXIES` and passes exactly that address on. |
| `api`            | NestJS API, jobs and CLI; runs migrations on start; needs `APP_URL`, database settings, the pepper variables, optional SMTP; trusts only `web` as a proxy hop.                                                                                   |
| `postgres`       | PostgreSQL (15 or newer; the stack pins a newer version by digest) with a volume; the port is not published.                                                                                                                                     |
| `mailpit`        | Development profile only: catches mails, web UI for tests.                                                                                                                                                                                       |

- Images are pinned by digest; containers run as non-root with a read-only filesystem.

**Security-relevant settings** (names fixed here; defaults, `.env.example` and Compose come with the infrastructure pull request):

| Variable                                   | Container | Meaning                                                                                                                                                                 |
| ------------------------------------------ | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PEPPER` / `PEPPER_FILE`                   | `api`     | current password pepper (required) ([ADR 0012](../adr/0012-passwords-and-sessions.md))                                                                                  |
| `PEPPER_ID`                                | `api`     | id of the current pepper, default `1`                                                                                                                                   |
| `PEPPER_PREVIOUS` / `PEPPER_PREVIOUS_FILE` | `api`     | previous pepper, optional, only during a rotation                                                                                                                       |
| `PEPPER_PREVIOUS_ID`                       | `api`     | id of the previous pepper, required with a previous pepper                                                                                                              |
| `TRUSTED_PROXIES`                          | `web`     | comma-separated CIDR list of the self-hoster's reverse proxies; `web` takes the client IP from `X-Forwarded-For` only from these; empty = the direct peer is the client |
| `REGISTRATION_MODE`                        | `api`     | initial registration mode, default `invite` ([ADR 0010](../adr/0010-instance-setup-and-registration-mode.md))                                                           |
| `HOUSEHOLD_INVITE_SIGNUP`                  | `api`     | initial value of `household_invite_signup`, default `false` ([ADR 0010](../adr/0010-instance-setup-and-registration-mode.md))                                           |

The client IP matters for rate limits and the audit log: the API trusts exactly one hop (`web`), and `web` trusts only the addresses in `TRUSTED_PROXIES`.

- Install, configuration (environment variables, secrets, SMTP), backup and restore, and update are described in the self-hosting how-to guides (planned, see [how-to](../how-to/README.md)); the Compose files and `.env.example` come with the infrastructure pull request.
