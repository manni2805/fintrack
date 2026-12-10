# 0018 – Configuration from the environment, validated at start

- Status: accepted
- Date: 2026-12-08
- Deciders: Claude Code (security decisions delegated by the owner on 2026-12-07)

## Context and problem statement

The API needs its public address, the database, the pepper, the registration defaults and an optional SMTP server. Self-hosters set these in Docker Compose; secrets must not appear in `.env`, `docker inspect` or logs. A typo must not lead to a half-working instance (for example mail silently off, or `http` links in mails). How is the configuration read and checked?

## Considered options

1. `@nestjs/config` with a schema library (Joi, Zod)
2. A small hand-written loader in `apps/api/src/config/` without a new dependency
3. Read `process.env` wherever a value is needed

## Decision outcome

Chosen option: "a small hand-written loader", because the rules are few but specific (`_FILE` variants, "set together" pairs, origin-only URLs) and a schema library would add a dependency for less than 300 lines of tested code.

- `loadConfig(env, readFile)` reads every variable once at start and returns a typed `AppConfig`, injected as `APP_CONFIG`. Nothing else reads `process.env`.
- **Fail fast:** every problem is collected; the API prints `Invalid configuration:` with one line per problem and exits with code 1 before it opens a port. A problem names the variable and the rule, **never the value**.
- **`X_FILE` for every variable** (Docker secrets): set either `X` or `X_FILE`, not both; a trailing line break is removed; an unreadable file is a problem (path and error code only). Empty values count as unset.
- `APP_URL` must be an origin (`http(s)`, no path, query, fragment or credentials) and `https` when `NODE_ENV=production` (set in the image).
- Mail is enabled exactly when `SMTP_HOST` is set ([ADR 0001](0001-optional-smtp-mail.md)); any other `SMTP_*` without it is a problem, so a future `GET /api/config` can report `mailEnabled` from one rule. `SMTP_TLS_MODE` is `starttls` (default), `implicit` or `none`.
- Pepper rotation variables of [ADR 0012](0012-passwords-and-sessions.md) are validated now (pairs complete, ids 1–32767 (`app_user.password_pepper_id` is a `smallint`) and different, values 32–1024 characters and different) and used by the authentication slice. `REGISTRATION_MODE` and `HOUSEHOLD_INVITE_SIGNUP` are initial values ([ADR 0010](0010-instance-setup-and-registration-mode.md)); `HOUSEHOLD_INVITE_SIGNUP` accepts only `true` or `false`.
- The migration command reads only the `DATABASE_*` variables (`loadDatabaseConfig`).
- [docs/reference/configuration.md](../reference/configuration.md) is the single source of the variable names.

### Consequences

- Good: misconfiguration is visible at the first start, with an actionable list and no leaked secret.
- Good: no new dependency; the loader is a pure function with unit tests for every rule.
- Bad: a new variable needs code, a test and a line in the reference by hand.

## More information

- `apps/api/src/config/app-config.ts` and its spec; [configuration guide](../how-to/self-hosting/configuration.md)
