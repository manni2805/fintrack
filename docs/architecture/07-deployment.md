# 7 Deployment view

![Deployment](../diagrams/deployment.svg)

Source: [`docs/diagrams/deployment.d2`](../diagrams/deployment.d2)

| Node / container | Role                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Reverse proxy    | Run by the self-hoster (not part of FinTrack): TLS termination, forwards to `web`. Must not strip the security headers.                    |
| `web`            | Serves the PWA, sets CSP and security headers ([ADR 0013](../adr/0013-csp-and-security-headers.md)), proxies `/api` to `api` (one origin). |
| `api`            | NestJS API, jobs and CLI; runs migrations on start; needs `APP_URL`, database settings, `PEPPER`/`PEPPER_FILE`, optional SMTP.             |
| `postgres`       | PostgreSQL with a volume; the port is not published.                                                                                       |
| `mailpit`        | Development profile only: catches mails, web UI for tests.                                                                                 |

- Images are pinned by digest; containers run as non-root with a read-only filesystem.
- Install, configuration (environment variables, secrets, SMTP), backup and restore, and update are described in the self-hosting how-to guides (planned, see [how-to](../how-to/README.md)); the Compose files and `.env.example` come with the infrastructure pull request.
