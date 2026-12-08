---
name: release-start
description: Start a release – create release/x.y.z from develop, bump the version, turn the Unreleased changelog into the release section with notes for self-hosters, and open the PR to main.
argument-hint: '<x.y.z>'
disable-model-invocation: true
---

# Start release $ARGUMENTS

Rules: CLAUDE.md rules 1, 3 and 5.

1. **Choose the version.** Read `CHANGELOG.md` → `Unreleased` and the commits since the last tag (`git describe --tags --abbrev=0 develop`, then `git log <last-tag>..develop`). Any `!` / `BREAKING CHANGE` → major (in `0.x`: minor); any `feat` → minor; otherwise patch. If `$ARGUMENTS` disagrees, tell the owner before continuing.
2. **Branch.** `git switch develop`, `git pull --ff-only`, `git switch -c release/$ARGUMENTS`.
3. **Bump.** Set `"version": "$ARGUMENTS"` in the root `package.json` – the single source of the version (rule 5). If workspace packages carry their own `version` field, report it instead of inventing a scheme. Do not use `pnpm version` (it would tag).
4. **Collect the notes for self-hosters** from the repository, not only from the changelog:
   - **Database migrations:** `git diff --name-status <last-tag>..HEAD -- apps/api` filtered to the migrations folder. For each new migration: what it changes, whether it is slow on large tables, and whether `down` is lossless. Remind self-hosters to back up PostgreSQL before updating (link the backup how-to).
   - **Environment variables:** `git diff <last-tag>..HEAD -- .env.example` and the configuration reference: new, renamed, removed, changed defaults, newly required.
   - **Breaking changes:** commits with `!` / `BREAKING CHANGE`, API contract changes, changed Compose services, ports, volumes or images.
   - **Security fixes:** anything that self-hosters should update for quickly.

   Compare with the "Notes for self-hosters" entries in `Unreleased`; anything missing there is a gap to report.

5. **Changelog.** Move the `Unreleased` entries into `## [$ARGUMENTS] - YYYY-MM-DD` (Keep a Changelog), starting with `### Notes for self-hosters` (migrations, environment variables, breaking changes – each "none" if none), then Added / Changed / Deprecated / Removed / Fixed / Security. Leave an empty `## [Unreleased]` and update the compare links at the bottom.
6. **Docs.** The self-hosting docs (install, configuration, update, backup and restore) match the release. A major version or a breaking change gets an upgrade guide linked from the changelog.
7. **Verify.** All checks green (`feature-pr` skill, step 2), including the Docker image build once it exists, and the release check script once it exists (`tools/verify-release.mjs`). If a script does not exist yet, say so.
8. **Commit.** `chore(release): prepare $ARGUMENTS` with a body listing the highlights and the notes for self-hosters (`prepare-commit` skill).
9. **Push and PR** – allowed without prior approval (rule 3): `git push -u origin release/$ARGUMENTS`, then `gh pr create --base main --head release/$ARGUMENTS --title "chore(release): $ARGUMENTS" --body-file <file>`. The body contains the changelog section.
10. **Report** to the owner (in German): version and reasoning, the notes for self-hosters, PR URL. The merge needs the owner's explicit OK; afterwards continue with the `release-finish` skill.
