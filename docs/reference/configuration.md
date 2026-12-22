# Configuration reference

Every setting of FinTrack is an environment variable. This page is the single source of their names, defaults and rules; the [configuration guide](../how-to/self-hosting/configuration.md) explains how to set them with Docker Compose. Decisions: [ADR 0018](../adr/0018-configuration-from-the-environment.md) (validation, `_FILE`), [ADR 0020](../adr/0020-client-address-and-rate-limits.md) (client address), [ADR 0010](../adr/0010-instance-setup-and-registration-mode.md) (registration), [ADR 0012](../adr/0012-passwords-and-sessions.md) (pepper), [ADR 0001](../adr/0001-optional-smtp-mail.md) (mail).

## Rules

- **Validated at start.** The API checks every variable before it opens a port. On a problem it prints all problems at once (`Invalid configuration:` followed by one line per problem) and exits with code 1. A problem names the variable, never its value.
- **`X_FILE`.** Every API variable `X` can instead be read from the file named by `X_FILE` (Docker secrets). Set either `X` or `X_FILE`, not both. A trailing line break in the file is removed. Secrets (`DATABASE_PASSWORD`, `PEPPER`, `PEPPER_PREVIOUS`, `SMTP_PASSWORD`, `VAPID_PRIVATE_KEY`) should always come from files.
- **Empty means unset.** `X=` behaves as if `X` were not set (its default applies).
- Values are case-sensitive (`invite`, not `Invite`).

## `api` container

| Variable                                   | Default                       | Rules and meaning                                                                                                                                                                                                                                                                                            |
| ------------------------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `APP_URL`                                  | – (required)                  | Public address of FinTrack as users open it, e.g. `https://fintrack.example.org`. An origin only: `http(s)`, no path, query, fragment or credentials; `https` when `NODE_ENV=production`. Links in mails and the `Origin` check are built from it.                                                           |
| `NODE_ENV`                                 | `production`                  | Set by the image. Do not change it: `production` enforces `https` in `APP_URL`.                                                                                                                                                                                                                              |
| `PORT`                                     | `3000`                        | Port the API listens on inside its container (1–65535). `web` expects `3000`.                                                                                                                                                                                                                                |
| `DATABASE_HOST`                            | – (required)                  | Host name of PostgreSQL; `postgres` in Compose.                                                                                                                                                                                                                                                              |
| `DATABASE_PORT`                            | `5432`                        | 1–65535.                                                                                                                                                                                                                                                                                                     |
| `DATABASE_NAME`                            | `fintrack`                    | Database name.                                                                                                                                                                                                                                                                                               |
| `DATABASE_USER`                            | `fintrack`                    | Database user; owns the schema (the migrations create the tables).                                                                                                                                                                                                                                           |
| `DATABASE_PASSWORD` / `_FILE`              | – (required)                  | Database password. Compose: secret file `secrets/db_password`.                                                                                                                                                                                                                                               |
| `PEPPER` / `PEPPER_FILE`                   | – (required)                  | Secret mixed into every password hash; the key that encrypts authenticator secrets is derived from it. 32–1024 characters. Never stored in the database. **Losing it invalidates every password and every authenticator**: back it up with the database. Compose: secret file `secrets/pepper`.              |
| `PEPPER_ID`                                | `1`                           | Id of the current pepper, an integer 1–32767, recorded with every password hash and authenticator secret. Raise it when you rotate the pepper.                                                                                                                                                               |
| `PEPPER_PREVIOUS` / `PEPPER_PREVIOUS_FILE` | – (unset)                     | Previous pepper, only during a rotation; 32–1024 characters, different from `PEPPER`. Set together with `PEPPER_PREVIOUS_ID`.                                                                                                                                                                                |
| `PEPPER_PREVIOUS_ID`                       | – (unset)                     | Id of the previous pepper; different from `PEPPER_ID`. Set together with `PEPPER_PREVIOUS`.                                                                                                                                                                                                                  |
| `REGISTRATION_MODE`                        | `invite`                      | `open`, `invite` or `closed`. Initial value of the instance setting: read on the first start, later changes of the variable have no effect.                                                                                                                                                                  |
| `HOUSEHOLD_INVITE_SIGNUP`                  | `false`                       | `true` or `false` (nothing else). Initial value of the instance setting: may a household invitation create a new account while `REGISTRATION_MODE` is `invite` or `closed`? No effect in `open`. With `true`, every household member can bring new users onto the instance.                                  |
| `AUTH_LOCAL_MFA`                           | `optional`                    | `optional` or `required` (nothing else). Second factor for the sign-in with a password: with `required` every user must set one up before anything else opens, and sessions without one end at once. Read at every start and not stored ([ADR 0024](../adr/0024-mfa-for-local-sign-in.md)).                  |
| `SMTP_HOST`                                | – (unset: no mail)            | SMTP server. **Mail is enabled exactly when `SMTP_HOST` is set**; without it FinTrack works without mail and every other `SMTP_*` variable must stay unset.                                                                                                                                                  |
| `SMTP_PORT`                                | `587`                         | 1–65535; usually 587 for `starttls`, 465 for `implicit`.                                                                                                                                                                                                                                                     |
| `SMTP_TLS_MODE`                            | `starttls`                    | `starttls` (plain connection upgraded with STARTTLS, required), `implicit` (TLS from the first byte) or `none` (no TLS: only for a relay on the same host or in a network you control, such as Mailpit; the API logs a warning at start).                                                                    |
| `SMTP_USER`                                | – (unset)                     | User name; set together with `SMTP_PASSWORD`, or neither when the server needs no authentication.                                                                                                                                                                                                            |
| `SMTP_PASSWORD` / `_FILE`                  | – (unset)                     | Password; set together with `SMTP_USER`. Compose: secret file `secrets/smtp_password` (an empty file counts as unset).                                                                                                                                                                                       |
| `SMTP_FROM`                                | – (required with `SMTP_HOST`) | Sender address: exactly one address, `fintrack@example.org` or `FinTrack <fintrack@example.org>` (no lists, no quoted names).                                                                                                                                                                                |
| `VAPID_PUBLIC_KEY`                         | – (unset: no Web Push)        | Public key for Web Push: 65 bytes, base64url. **Web Push is on exactly when all three `VAPID_*` variables are set**; the API refuses to start with only some of them or with keys that do not belong together. Make a pair with `node dist/cli.js vapid-keys` ([guide](../how-to/self-hosting/web-push.md)). |
| `VAPID_PRIVATE_KEY` / `_FILE`              | – (unset)                     | Private key: 32 bytes, base64url. Compose: secret file `secrets/vapid_private_key` (an empty file counts as unset).                                                                                                                                                                                          |
| `VAPID_SUBJECT`                            | – (unset)                     | Where a push service can reach you: `mailto:` with one address, or an `https:` URL. The push services see it.                                                                                                                                                                                                |
| `LOG_LEVEL`                                | `info`                        | `fatal`, `error`, `warn`, `info`, `debug` or `verbose`. Logs are JSON lines on stdout/stderr and never contain cookies, tokens, passwords, request bodies, client addresses or error messages (only error name, SQLSTATE and stack frames).                                                                  |

The CLI (`docker compose exec api node dist/cli.js …`) runs with the environment of the `api` container and reads only `APP_URL` (for its links) and the `DATABASE_*` variables; it does not need the pepper and reports invalid values like the API does, by name only. `vapid-keys` reads nothing at all.

Only these variables configure FinTrack; the API ignores others. `REGISTRATION_MODE` and `HOUSEHOLD_INVITE_SIGNUP` are stored in the database at the first start; after that the administrator changes them in FinTrack, not here ([guide](../how-to/self-hosting/configuration.md#registration)).

## `web` container

| Variable          | Default   | Rules and meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TRUSTED_PROXIES` | – (empty) | Addresses or CIDR ranges of your reverse proxy, separated by commas or spaces (e.g. `10.91.80.1` – the gateway of the `frontend` network, for a reverse proxy on the same host – or `192.168.1.10, fd00::/64`). Only from these peers does `web` take the client address from `X-Forwarded-For` (the rightmost address that is not trusted). Empty: the direct peer is the client and `X-Forwarded-For` is ignored; `web` logs a warning at start. An invalid address or a too broad range (`0.0.0.0/0`, `::/0`, IPv4 shorter than `/8`, IPv6 shorter than `/16`) stops the container with a message naming the entry. |

`web` always passes exactly one address to the API (`X-Forwarded-For` and `X-Real-IP` are overwritten, `Forwarded` and `X-Forwarded-Host/Proto` are removed); the API trusts exactly this one hop. The client address is used for rate limits and recorded in the audit log, never in log lines.

## Docker Compose (`compose.yaml`)

These are read by Docker Compose from `.env`, not by FinTrack:

| Variable           | Default     | Meaning                                                                                                     |
| ------------------ | ----------- | ----------------------------------------------------------------------------------------------------------- |
| `WEB_BIND_ADDRESS` | `127.0.0.1` | Host address the `web` port is published on. Keep `127.0.0.1` when the reverse proxy runs on the same host. |
| `WEB_PORT`         | `8080`      | Host port of `web`.                                                                                         |

Secret files in `./secrets/` (Docker secrets, mounted to `/run/secrets/`):

| File                        | Used as                              | Required                          |
| --------------------------- | ------------------------------------ | --------------------------------- |
| `secrets/db_password`       | `DATABASE_PASSWORD_FILE`, PostgreSQL | yes                               |
| `secrets/pepper`            | `PEPPER_FILE`                        | yes                               |
| `secrets/smtp_password`     | `SMTP_PASSWORD_FILE`                 | the file must exist; may be empty |
| `secrets/vapid_private_key` | `VAPID_PRIVATE_KEY_FILE`             | the file must exist; may be empty |

The `migrate` service needs only the `DATABASE_*` variables.

## Development (`compose.dev.yaml`)

| Variable            | Default        | Meaning                                                                                        |
| ------------------- | -------------- | ---------------------------------------------------------------------------------------------- |
| `DATABASE_PASSWORD` | `fintrack-dev` | Password of the development database. Development only; the stack listens on `127.0.0.1` only. |
| `DATABASE_PORT`     | `5432`         | Host port of the development database.                                                         |

## PostgreSQL

FinTrack needs **PostgreSQL 15 or newer** (the schema uses `ON DELETE SET NULL (column)`). The Compose files and the integration tests pin PostgreSQL 18 by digest.

`compose.yaml` fixes the `frontend` network to `10.91.80.0/24` (gateway `10.91.80.1`); change it in a `compose.override.yaml` if it collides with one of your networks.
