# 3 Context and scope

![Context of FinTrack](../diagrams/context.svg)

Source: [`docs/diagrams/context.d2`](../diagrams/context.d2)

## Business context

| Neighbour                        | Exchange with FinTrack                                                                                                                                                                   |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Household members**            | Use the PWA: goals, bookings, accounts, exemption, households, settings. Persons without an account (E2) are data, not users.                                                            |
| **Instance admin (self-hoster)** | Creates the instance admin on first start ([ADR 0010](../adr/0010-instance-setup-and-registration-mode.md)), creates reset links without mail, runs CLI commands, backs up the database. |
| **SMTP server** (optional)       | Receives invitation and password reset mails ([ADR 0001](../adr/0001-optional-smtp-mail.md)).                                                                                            |
| **Web Push services** (optional) | Deliver notifications to installed PWAs; FinTrack only sends to their endpoints.                                                                                                         |
| **Pane**                         | Design system used at build time: components, styles, tokens, icons, built-in texts.                                                                                                     |
| **Contributors and Claude Code** | Develop FinTrack through pull requests under `CLAUDE.md`.                                                                                                                                |

## Technical context

| Interface             | Form                                                                                         |
| --------------------- | -------------------------------------------------------------------------------------------- |
| Browser ↔ FinTrack    | HTTPS through the self-hoster's reverse proxy; one origin: the PWA at `/`, the API at `/api` |
| API ↔ PostgreSQL      | SQL over the Compose network; the port is not published                                      |
| API → SMTP            | SMTP with STARTTLS or TLS; configured by environment variables                               |
| API → Web Push        | HTTPS to the push service of the subscription (allow-listed hosts, no redirects)             |
| Admin → API container | CLI commands with `docker compose exec api …`                                                |

Out of scope: online banking, bank logos in the repository, OIDC and passkeys in v1, a mail server, multiple currencies.
