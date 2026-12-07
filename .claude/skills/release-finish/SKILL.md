---
name: release-finish
description: Finish a release or hotfix after its PR into main is merged – tag vX.Y.Z on main, create the GitHub release with notes for self-hosters, check the Docker images and back-merge main into develop via PR.
argument-hint: '<x.y.z>'
disable-model-invocation: true
---

# Finish release $ARGUMENTS

Tags, releases, merges and image publishing need the owner's explicit OK (CLAUDE.md rule 3). Ask before each of these steps.

1. **Check.** The PR `release/$ARGUMENTS` (or `hotfix/$ARGUMENTS`) → `main` is merged with a merge commit and CI on `main` is green.
2. **Tag.** `git switch main`, `git pull --ff-only`, then an annotated tag on the merge commit: `git tag -a v$ARGUMENTS -m "FinTrack $ARGUMENTS"`. Show the owner the commit it points to; after their OK `git push origin v$ARGUMENTS`.
3. **GitHub release.** Release notes in English, written to a file outside the repository, from the `CHANGELOG.md` section of `$ARGUMENTS`. They start with the **notes for self-hosters**: back up PostgreSQL first, database migrations (and whether they run automatically on start-up), new or changed environment variables, breaking changes with the steps to migrate, link to the update how-to. Then: `gh release create v$ARGUMENTS --title "FinTrack $ARGUMENTS" --notes-file <file> --verify-tag`, with `--prerelease` exactly when the version has a pre-release part (e.g. `1.0.0-rc.1`).
4. **Docker images.** FinTrack is not published to npm. A release produces the `web` and `api` images through the release workflow. If the workflow does not exist yet, say so – nothing is built by hand. When it exists: tell the owner which approval the run needs, then report the image tags and their `sha256` digests. Claude never pushes images itself. The documented Compose file is updated to the new digests in a follow-up PR into `develop`.
5. **Back-merge.** Open a PR `main` → `develop`: `gh pr create --base develop --head main --title "chore(release): back-merge $ARGUMENTS into develop" --body-file <file>`. Merge it with a merge commit after green CI and the owner's OK. If there are conflicts, resolve them on a branch `feature/back-merge-$ARGUMENTS` created from `main`, never by force-pushing.
6. **Clean up.** Delete the release branch on GitHub (with the owner's OK) and locally (`git branch -d`, never `-D`).
7. **Report** to the owner (in German): tag, release URL, image digests (or "release workflow does not exist yet"), back-merge PR.
