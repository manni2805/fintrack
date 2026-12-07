---
name: check-pinning
description: Verify that every dependency, tool, GitHub Action and Docker image is pinned to an exact version or digest (CLAUDE.md rule 4). Use after changing dependencies, workflows, Dockerfiles, compose files, Testcontainers images or tool versions, and before every PR.
---

# Check pinned versions

1. **Run `pnpm check:pinning`** (`tools/check-pinning.mjs`). If the script does not exist yet, say so and do the checks below by hand. It is meant to fail on:
   - ranges (`^`, `~`, `>`, `<`, `*`, `x`, `latest`, dist-tags, `||`, `workspace:^`, Git URLs without a commit) in **every** `package.json` of the workspace (root, `apps/web`, `apps/api`, `packages/shared`, `e2e`); internal packages use `workspace:*`;
   - a range under `overrides` in `pnpm-workspace.yaml`, or `pnpm.overrides` in a `package.json` (ignored by current pnpm);
   - a `packageManager` value that is not `pnpm@<exact>`;
   - `engines.node` that is not exact or differs from `.nvmrc`;
   - a GitHub Action `uses:` without a 40-character commit SHA and a `# vX.Y.Z` comment;
   - a container image without an `@sha256:` digest – in `Dockerfile`s (every `FROM`, including build stages), `compose*.yaml`, GitHub workflows (`container:`, `services:`) and Testcontainers code (`new PostgreSqlContainer('postgres:<version>@sha256:…')`);
   - a tool version (D2) without a checksum entry.
2. **Check by hand** what the script cannot see:
   - `.npmrc` still contains `save-exact=true` and `engine-strict=true`; `minimumReleaseAge` is set in `pnpm-workspace.yaml`;
   - `pnpm-lock.yaml` is committed and matches (`pnpm install --frozen-lockfile` succeeds);
   - new dependencies were added with an exact version and are at least 7 days old;
   - an image tag next to a digest names the same release (`postgres:18.1@sha256:…`, not `postgres:latest@sha256:…`), and the same image has the **same digest** everywhere (Compose for production and development, Testcontainers, CI) – tests must run against the PostgreSQL that self-hosters run;
   - the Node version in Dockerfiles matches `.nvmrc`; the Playwright image matches the `@playwright/test` version;
   - Dependabot (`.github/dependabot.yml`) covers npm, GitHub Actions and Docker (Dockerfiles and Compose);
   - versions are documented where the rules ask for it (`docs/development.md`, ADRs).
3. **No side-effect bumps.** Pinned versions change only through Dependabot PRs approved by the owner, or a dedicated PR for a security fix. Do not bump versions as part of other work.
4. **Report** the result as a short list; for every violation name the file and the line.
