# 0020 – Client address through exactly one trusted hop, and a global rate limit

- Status: accepted
- Date: 2026-12-08
- Deciders: Claude Code (security decisions delegated by the owner on 2026-12-07)

## Context and problem statement

Rate limits and the audit log need the client's address. Between the browser and the API sit the self-hoster's reverse proxy and the `web` container, and any client can send its own `X-Forwarded-For`. [ADR 0012](0012-passwords-and-sessions.md) fixes the model (the API trusts one hop, `web` trusts `TRUSTED_PROXIES`). How is it implemented, and which rate limit applies before the authentication slice adds its own?

## Considered options

1. API trusts `X-Forwarded-For` as sent (`trust proxy` = true)
2. API trusts one hop (`web`); `web` derives the address with nginx `real_ip` from `TRUSTED_PROXIES` and overwrites the header
3. Configure the trusted proxies in the API and let `web` append

## Decision outcome

Chosen option 2, as ADR 0012 requires.

- **API:** Express `trust proxy` = `1`; `req.ip` is the last address in `X-Forwarded-For`, which only `web` sets.
- **web:** at container start `/docker-entrypoint.d/15-trusted-proxies.sh` turns `TRUSTED_PROXIES` (comma- or space-separated addresses or CIDR ranges; anything but hex digits, `.`, `:` and `/` stops the container) into `set_real_ip_from` lines plus `real_ip_header X-Forwarded-For` and `real_ip_recursive on`. Empty: no `real_ip` at all, the direct peer is the client. Towards the API nginx **overwrites** `X-Forwarded-For` and `X-Real-IP` with `$remote_addr` and removes `Forwarded`, `X-Forwarded-Host` and `X-Forwarded-Proto`.
- **Checked:** `tools/check-web-proxy.mjs` (CI job "Docker build") runs the web image against a stub API: a forged header from an untrusted peer does not change the address; behind a trusted proxy the address that proxy appended is used, not the forged leftmost one. The API side (forged header cannot escape the limit) is an integration test.
- **Global rate limit:** `@nestjs/throttler` with 300 requests per minute per client address for every route, `429 RATE_LIMITED` with `Retry-After`. `GET /api/health` is exempt ([ADR 0015](0015-public-health-endpoint.md)).
- **Counters in memory** for this global limit: FinTrack runs one API instance, and a restart resetting a per-minute window is harmless. The stricter per-route and per-account limits of ADR 0012 (sign-in, reset, invitations) come with the authentication slice and keep their counters in PostgreSQL as ADR 0012 says.

### Consequences

- Good: a client cannot choose its address; the self-hoster configures one list in one place.
- Good: the behaviour is tested end to end against the real nginx configuration.
- Bad: a reverse proxy on the same host reaches `web` through Docker's gateway, so `TRUSTED_PROXIES` must name the gateway of the `frontend` network, which can change when the network is recreated (documented in the configuration guide).
- Bad: the in-memory limit does not survive restarts and would not be shared by several API instances.

## More information

- `apps/api/src/app.setup.ts`, `apps/api/src/http/rate-limit.ts`, `apps/web/nginx/`, `tools/check-web-proxy.mjs`; [configuration guide](../how-to/self-hosting/configuration.md#reverse-proxy-and-client-address)
