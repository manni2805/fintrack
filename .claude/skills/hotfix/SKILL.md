---
name: hotfix
description: Fix a bug in a released version – branch hotfix/x.y.z from main, reproduce it with a failing test, fix it, bump the patch version and open the PR to main.
argument-hint: '<x.y.z>'
disable-model-invocation: true
---

# Hotfix $ARGUMENTS

Rules: CLAUDE.md rules 1, 3, 5, 6 and 8.

1. **Version.** `$ARGUMENTS` must be the next patch version after the latest tag on `main` (`git describe --tags --abbrev=0 main`). If not, tell the owner.
2. **Branch.** `git switch main`, `git pull --ff-only`, `git switch -c hotfix/$ARGUMENTS`.
3. **Reproduce with a test first** (red) – unit, integration (real PostgreSQL) or E2E, whichever shows the bug closest to its cause. Keep the failing output for the report. Then fix (green). Keep the change minimal: no features, no refactoring beyond the fix.
4. **Security fixes.** If the bug is a vulnerability, do not describe the exploit in commit messages, the PR or the changelog before the release is out; report the details to the owner only. Record the decision in an ADR if the fix changes the security baseline.
5. **Migrations.** Avoid them in a hotfix. If one is unavoidable, follow the `new-migration` skill and report it to the owner before continuing.
6. **Bump and changelog.** Version `$ARGUMENTS` in the root `package.json`; `CHANGELOG.md` gets `## [$ARGUMENTS] - YYYY-MM-DD` with `### Notes for self-hosters` (normally "none") and a `### Fixed` or `### Security` entry. Update the compare links.
7. **Verify.** All checks green (`feature-pr` skill, step 2).
8. **Commits.** `fix(<scope>): …` for the fix, `chore(release): prepare $ARGUMENTS` for the bump (`prepare-commit` skill).
9. **Push and PR** – allowed without prior approval (rule 3): `git push -u origin hotfix/$ARGUMENTS`, then `gh pr create --base main --head hotfix/$ARGUMENTS --title "fix: … ($ARGUMENTS)" --body-file <file>`.
10. After the owner merged the PR, continue with the `release-finish` skill (tag, release, images, back-merge `main` → `develop`).
