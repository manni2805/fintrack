# 0015 – Public, minimal `GET /api/health`

- Status: accepted
- Date: 2026-12-08
- Deciders: Claude Code (security decisions delegated by the owner on 2026-12-07)

## Context and problem statement

Docker health checks, the reverse proxy and the E2E tests need to know whether the API is up. A health endpoint that reports versions or dependency details helps an attacker pick exploits. What does the endpoint answer, and to whom?

## Considered options

1. No health endpoint (process checks only)
2. A detailed, authenticated health endpoint
3. A public endpoint with a minimal answer

## Decision outcome

Chosen option: "public endpoint with a minimal answer".

- `GET /api/health` needs no session and answers `200 {"status":"ok"}` when the API process serves requests. It reports no version, no build, no database, mail or job details, and sets `Cache-Control: no-store`.
- It **never touches the database**, so a slow database does not make the container restart in a loop. A database readiness check, if needed later, is a separate decision.
- It is **exempt from rate limiting**: Docker and proxies poll it often, and the rate-limit counters live in PostgreSQL, which the endpoint must not touch. It is cheap and reveals nothing, so the missing limit costs nothing.

### Consequences

- Good: usable by Docker, proxies and tests without credentials; nothing to fingerprint.
- Bad: operators see only "up" or "down"; details come from the logs.

## More information

- Implementation: `apps/api/src/health/`, type `HealthResponse` in `@fintrack/shared`
