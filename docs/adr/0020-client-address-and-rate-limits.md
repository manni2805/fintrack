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
- **web:** at container start `/docker-entrypoint.d/15-trusted-proxies.sh` turns `TRUSTED_PROXIES` (comma- or space-separated addresses or CIDR ranges) into `set_real_ip_from` lines plus `real_ip_header X-Forwarded-For` and `real_ip_recursive on`. Empty: no `real_ip` at all, the direct peer is the client, and a warning is logged. An invalid address or a range that trusts too much (`0.0.0.0/0`, `::/0`, IPv4 shorter than `/8`, IPv6 shorter than `/16`) stops the container with a message.
- **Fixed `frontend` network:** `10.91.80.0/24` with the gateway `10.91.80.1`. A reverse proxy on the same host reaches `web` through that gateway (Docker's port publishing), so `10.91.80.1` is a stable value for `TRUSTED_PROXIES`; a collision is resolved in `compose.override.yaml`. Towards the API nginx **overwrites** `X-Forwarded-For` and `X-Real-IP` with `$remote_addr` and removes `Forwarded`, `X-Forwarded-Host` and `X-Forwarded-Proto`.
- **Checked:** `tools/check-web-proxy.mjs` (CI job "Docker build") runs the web image against a stub API: a forged header from an untrusted peer does not change the address; behind a trusted proxy the address that proxy appended is used, not the forged leftmost one; too broad entries stop the container. The API side (forged header cannot escape the limit) is an integration test.
- **Global rate limit:** `@nestjs/throttler` with 300 requests per minute per client address for every route, `429 RATE_LIMITED` with `Retry-After`. `GET /api/health` is exempt ([ADR 0015](0015-public-health-endpoint.md)).
- **Counters in memory** for this global limit – accepted (owner review of PR 9): FinTrack runs exactly one API instance, and a restart resetting a per-minute window is harmless. This applies only to the global limit. The stricter per-route and per-account limits of ADR 0012 (sign-in, reset, invitations) are decided and built in the authentication slice, with their counters in PostgreSQL as ADR 0012 says.
- **Per-route and per-account limits** (authentication slice, 2026-12-08): new pre-sessions, sign-in (per address, per account and address in two tiers, and per account) and setup count in PostgreSQL (`rate_limit_counter`), keyed by the SHA-256 of limiter name and subject, in fixed windows; an IPv6 address counts as its /64 prefix, because one client usually owns a whole /64 (an IPv4-mapped address counts as the IPv4 address); expired windows are deleted hourly. They answer the same `429 RATE_LIMITED` with `Retry-After` as the global limit and come on top of it. Values and reasons: [ADR 0012](0012-passwords-and-sessions.md#implementation-authentication-api-part-1-2026-12-08), table in the [API reference](../reference/api.md#rate-limits). The client address is also recorded in the audit log (`meta.ip`), never in log lines.
- **Account deletion** (2026-12-14) has no counters of its own: `POST /api/auth/account/deletion` shares those of the current password (20 per 15 minutes per address, 5 per 15 minutes per account) with the password change and the changes of the second factor, and those of the codes with the latter. Separate counters would let a stolen session guess twice as often.

### The check in the administration

Added on 2026-12-22 with the status of the administration ([ADR 0030](0030-instance-administration.md#the-status)). A forgotten `TRUSTED_PROXIES` breaks nothing that anybody sees, but every user then shares one address and its limits. The API cannot read the variable, because only `web` has it. It can see the result:

- **The gateway** of the container is where a reverse proxy on the same host comes from. The API reads it from its own routes, `/proc/net/route` and `/proc/net/ipv6_route`: the gateway of the default route. The `api` container is in two networks, but `backend` is internal and has none. So it also works for a changed `frontend` network, and there is no variable that could be wrong as well.
- If the client address of the administrator's own request is that gateway, the status says so (`clientAddressIsGateway`). It is read with every request.
- Outside Linux, without a default route or with a file it does not understand, it says `false` and logs nothing: it does not know.

What it does not find or gets wrong:

- **A reverse proxy on another machine** that is missing in `TRUSTED_PROXIES`: its address is not the gateway. The status ([S34](../reference/screens/S34-status.md)) shows the address, so the administrator can compare it.
- **Somebody who opens FinTrack on the server itself,** without the proxy, comes from the gateway as well. That is a false alarm.
- A container engine that forwards ports in another way than Docker, for example Podman without root, may show another address than the gateway. That is not tested yet.

### Consequences

- Good: a client cannot choose its address; the self-hoster configures one list in one place.
- Good: the behaviour is tested end to end against the real nginx configuration.
- Bad: the fixed `frontend` range can collide with a network of the host; the self-hoster then overrides it.
- Bad: the in-memory limit does not survive restarts and would not be shared by several API instances.

## More information

- `apps/api/src/app.setup.ts`, `apps/api/src/http/rate-limit.ts`, `apps/api/src/auth/rate-limit/`, `apps/web/nginx/`, `tools/check-web-proxy.mjs`; [configuration guide](../how-to/self-hosting/configuration.md#reverse-proxy-and-client-address)
