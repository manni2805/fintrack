# 0019 – Structured logging without personal data

- Status: accepted
- Date: 2026-12-08
- Deciders: Claude Code (security decisions delegated by the owner on 2026-12-07)

## Context and problem statement

FinTrack handles financial data, and its logs end up in `docker logs`, log shippers and bug reports. `CLAUDE.md` rule 8 forbids personal data in logs; ASVS asks for logs that still help to investigate. What does the API log, in which format, and how are secrets kept out?

## Considered options

1. A logging library (pino with `nestjs-pino`, winston) with its redaction paths
2. Nest's built-in `ConsoleLogger` in JSON mode with a redacting subclass and an allow-list access log
3. Plain text logs

## Decision outcome

Chosen option: "Nest's `ConsoleLogger` in JSON mode", because Nest 12 writes one JSON object per line on its own, and an allow-list is safer than any deny-list of paths.

- `AppLogger` extends `ConsoleLogger({ json: true })`; `LOG_LEVEL` maps to Nest's levels. Every structured value is deep-copied and properties are replaced by `[REDACTED]` (also nested, in arrays, with cycles marked) when their name contains `password`, `passwd`, `secret`, `token`, `pepper`, `cookie`, `authorization`, `session`, `credential`, `hash`, `email`/`e-mail`, `iban`, `amount`, `balance`, `cents`, `forwarded` or `body` (any case, so `passwordHash`, `newEmail`, `amountCents` too), or has `ip`, `key` or `apiKey` as a whole word (`clientIp`, `x-real-ip`, `api_key`, but not `description` or `monkey`).
- **Access log by allow-list:** one record per request with method, the **route pattern** (`/api/goals/:id`, never the URL with ids or the query; `null` for unknown routes), status and duration. No headers, no client address, no user agent, no body. Successful health checks are not logged.
- **Errors:** unexpected exceptions (status 500) are logged with the error name, the SQLSTATE of a database error (`driverError.code`) and the stack frames (`at …` lines only). Never the message: PostgreSQL and TypeORM messages quote request values (`invalid input syntax for type uuid: "…"`), and the stack's first lines repeat it. The client gets `INTERNAL_ERROR` without details ([ADR 0017](0017-api-conventions.md)). Expected server errors – an `ApiException` the API throws on purpose with a 5xx status, such as `503 EXPORT_BUSY` or `503 MAIL_DELIVERY_FAILED` – are not faults: they are logged as one warning `Answered with an expected server error` with `status` and `errorCode` only (no params, message or stack; not `code`, which is masked), so they raise no false alarm (2026-12-18). Client errors are not logged beyond the access record.
- **web (nginx):** `$time_iso8601 "$request_method $uri" $status $body_bytes_sent $request_time` – no address, no query string, no referer, no user agent. `server_tokens off`.
- The audit log of security events ([ADR 0012](0012-passwords-and-sessions.md)) is a database table, not part of these logs.

### Consequences

- Good: logs can be shared for support without exposing users; secrets passed by mistake are masked.
- Good: no logging dependency.
- Bad: investigating abuse by address needs the reverse proxy's logs or the future audit log.
- Bad: redaction by property name can over-mask harmless fields (for example `tokenCount`); acceptable.

## More information

- `apps/api/src/logging/`, `apps/api/src/http/access-log.ts`, `apps/web/nginx/nginx.conf`; integration test "logging" in `apps/api/test/integration/http-foundation.spec.ts`; the levels of server errors in `apps/api/src/http/problem-details.filter.spec.ts`
