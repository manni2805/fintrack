# 0022 – Container images, Compose stack and migrations

- Status: accepted
- Date: 2026-12-08
- Deciders: Claude Code (security decisions delegated by the owner on 2026-12-07)

## Context and problem statement

Self-hosters run FinTrack with Docker Compose ([ADR 0007](0007-stack-and-monorepo.md)). The images must be small, reproducible and hardened (`CLAUDE.md` rules 4 and 8), and the database schema must be current before the API serves requests. Which images, how are they built, and who runs the migrations?

## Considered options

- Base images: Debian slim, Alpine, distroless
- Migrations: the API runs them on start; a one-shot `migrate` service before the API; a manual command

## Decision outcome

**Images** (all pinned by digest, updated by Dependabot):

| Image                         | Base                                            | Runs as           |
| ----------------------------- | ----------------------------------------------- | ----------------- |
| `api` (`apps/api/Dockerfile`) | `node:26.15.0-alpine3.24` (version of `.nvmrc`) | `node` (uid 1000) |
| `web` (`apps/web/Dockerfile`) | `nginxinc/nginx-unprivileged:1.31.7-alpine3.24` | uid 101           |
| `postgres`                    | `postgres:18.7-alpine3.24`                      | uid 70            |
| `mailpit` (development)       | `axllent/mailpit:v1.34.1`                       | uid 1000          |

- nginx follows the **mainline** branch, which nginx recommends for general use: it gets fixes first, while stable only gets critical fixes. Dependabot proposes the next mainline release.
- Multi-stage builds from the repository root: pnpm in the `packageManager` version installed with npm, `pnpm install --frozen-lockfile --ignore-scripts` for the one app; the API ships a pruned production install (`pnpm deploy --prod`) and its runtime image has npm, npx, corepack and yarn removed; `web` ships only the static build and nginx configuration. Application files are owned by root and read-only for the user. Alpine over distroless because the official Node and nginx-unprivileged images exist for it and `pg_isready`/`wget` serve as health checks.
- License texts: the API image has those of FinTrack and of its npm packages in `/app/licenses/`. `tools/api-licenses.mjs` collects them from the pruned install, and the build fails if a package has none.
- Compose: every service `read_only`, `no-new-privileges`, `cap_drop: ALL`, writable paths on `tmpfs` only, a health check, `restart: unless-stopped`. PostgreSQL is on an `internal` network and publishes no port; `api` is also on `frontend` for SMTP egress; only `web` publishes a port, on `127.0.0.1` by default. Secrets are Docker secret files; `.env.example` holds placeholders only. The images are built locally (`docker compose up --build`) under the names `fintrack-api:local` (built by `api`, reused by `migrate` with `pull_policy: never`, so it is built once) and `fintrack-web:local`, with `pull_policy: build`, so Compose never pulls them; a registry is a later decision. The `frontend` network has a fixed range ([ADR 0020](0020-client-address-and-rate-limits.md)). In `web`, nginx resolves `api` through Docker's DNS at request time, so a restarted API is found again; errors nginx generates itself keep the security headers, and below `/api/` they are problem+json.
- **Migrations:** a one-shot `migrate` service (the API image, `node dist/database/migrate.js run`) runs after PostgreSQL is healthy; `api` starts only after it completed successfully. The API itself never migrates: at start it checks for pending migrations and exits with a clear message if there are any. This differs from "runs migrations on start" in the first draft of [arc42 §7](../architecture/07-deployment.md), now updated.
- The integration tests read the PostgreSQL image from `compose.dev.yaml`, so tests, development and production use the same digest. PostgreSQL 15 is the minimum (`ON DELETE SET NULL (column)`).

**A database that is newer than the API (2026-12-22)**

- After going back to an older version, the database can have migrations that version does not know. It could fail or write wrong data, so it refuses: `migrate run`, `revert` and `show`, the start of the API and the admin commands (`cli.js`, which write to the same database) stop with exit code 1 before they write anything. The message names the unknown migrations and the guide for going back.
- "Newer" means that `typeorm_migrations` has a name that is not in the list of this version. Versions and timestamps are not compared: a migration merged late can have an older timestamp. An unknown migration is reported before pending ones. The check is one query at the start.
- There is no switch to ignore it. An older version cannot know whether a newer schema is harmless; the way back is the backup, the way forward the newer version.
- Docker restarts a refused API again and again. Nest's messages are therefore held back until the check has passed, so each attempt logs one line, the reason. The price: while the database does not answer, the failed attempts to connect appear in the log only when the API gives up (about 15 seconds if the connection is refused), no longer one by one.

### Consequences

- Good: a failed migration stops the start visibly (`docker compose ps` shows `migrate` exited non-zero) instead of an API that crash-loops or serves an old schema; the API process needs no DDL logic at runtime.
- Good: small images without package managers or shells needed at runtime beyond Alpine's base.
- Good: an older version cannot damage a newer database, and going back by mistake costs nothing: the newer version still starts.
- Bad: versions from before 2026-12-22 do not have the check.
- Bad: building on the self-hoster's host takes minutes and needs the source; published images would need a registry, signing and a release workflow.
- Bad: a PostgreSQL major upgrade (e.g. 18 → 19) needs a dump and restore; Dependabot PRs for it must not be merged without notes for self-hosters.

## More information

- `compose.yaml`, `compose.dev.yaml`, `apps/*/Dockerfile`, `apps/api/src/database/migrate.ts`, `apps/api/src/create-app.ts`; [update guide](../how-to/self-hosting/update.md#go-back-to-the-version-before); [install guide](../how-to/self-hosting/install.md)
