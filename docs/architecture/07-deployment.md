# 7 Deployment view

![Deployment](../diagrams/deployment.svg)

Source: [`docs/diagrams/deployment.d2`](../diagrams/deployment.d2)

| Node / container | Role                                                                                                                                                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reverse proxy    | Run by the self-hoster (not part of FinTrack): TLS termination, forwards to `web` with `X-Forwarded-For`. Must not strip the security headers. Its addresses go into `TRUSTED_PROXIES`.                                                          |
| `web`            | Serves the PWA, sets CSP and security headers ([ADR 0013](../adr/0013-csp-and-security-headers.md)), proxies `/api` to `api` (one origin). Derives the client IP with nginx `real_ip` from `TRUSTED_PROXIES` and passes exactly that address on. |
| `migrate`        | One-shot service with the `api` image: applies the database migrations after `postgres` is healthy, then exits; `api` starts only after it succeeded ([ADR 0022](../adr/0022-container-images-and-migrations.md)).                               |
| `api`            | NestJS API, jobs and CLI; refuses to start while migrations are pending or if the database is newer than itself; needs `APP_URL`, database settings, the pepper variables, optional SMTP; trusts only `web` as a proxy hop.                      |
| `postgres`       | PostgreSQL (15 or newer; the stack pins a newer version by digest) with a volume; the port is not published.                                                                                                                                     |
| `mailpit`        | Development only (`compose.dev.yaml`): catches mails, web UI for tests.                                                                                                                                                                          |

- Images are pinned by digest; containers run as non-root with a read-only filesystem, `no-new-privileges` and no capabilities ([ADR 0022](../adr/0022-container-images-and-migrations.md)). `postgres` is on an internal network; only `web` publishes a port (`127.0.0.1:8080` by default).

**Security-relevant settings** (all variables, defaults and rules: [configuration reference](../reference/configuration.md)):

| Variable                                   | Container | Meaning                                                                                                                                                                 |
| ------------------------------------------ | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PEPPER` / `PEPPER_FILE`                   | `api`     | current password pepper (required) ([ADR 0012](../adr/0012-passwords-and-sessions.md))                                                                                  |
| `PEPPER_ID`                                | `api`     | id of the current pepper, default `1`                                                                                                                                   |
| `PEPPER_PREVIOUS` / `PEPPER_PREVIOUS_FILE` | `api`     | previous pepper, optional, only during a rotation                                                                                                                       |
| `PEPPER_PREVIOUS_ID`                       | `api`     | id of the previous pepper, required with a previous pepper                                                                                                              |
| `TRUSTED_PROXIES`                          | `web`     | comma-separated CIDR list of the self-hoster's reverse proxies; `web` takes the client IP from `X-Forwarded-For` only from these; empty = the direct peer is the client |
| `REGISTRATION_MODE`                        | `api`     | initial registration mode, default `invite` ([ADR 0010](../adr/0010-instance-setup-and-registration-mode.md))                                                           |
| `AUTH_LOCAL_MFA`                           | `api`     | second factor for the sign-in with a password, `optional` (default) or `required` ([ADR 0024](../adr/0024-mfa-for-local-sign-in.md))                                    |
| `HOUSEHOLD_INVITE_SIGNUP`                  | `api`     | initial value of `household_invite_signup`, default `false` ([ADR 0010](../adr/0010-instance-setup-and-registration-mode.md))                                           |

The client IP matters for rate limits and the audit log: the API trusts exactly one hop (`web`), and `web` trusts only the addresses in `TRUSTED_PROXIES`.

- [Install](../how-to/self-hosting/install.md), [configuration](../how-to/self-hosting/configuration.md) (environment variables, secrets, reverse proxy, SMTP), [backup and restore](../how-to/self-hosting/backup-and-restore.md) and [update](../how-to/self-hosting/update.md) are self-hosting how-to guides. Compose files: `compose.yaml` (self-hosting), `compose.dev.yaml` (development).
