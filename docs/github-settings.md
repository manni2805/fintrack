# GitHub settings

Settings of the repository `manni2805/fintrack` that the rules in [CLAUDE.md](../CLAUDE.md) and [CONTRIBUTING.md](../CONTRIBUTING.md) rely on. This page records them so that they can be checked and re-applied.

The owner is the only maintainer and cannot approve their own pull requests, so protection works through **required pull requests, resolved conversations and green checks**, not approvals.

> **Every `gh` command below that changes something is only run after the owner's explicit approval** (CLAUDE.md rule 3). The read-only commands at the end of each section can be run at any time to check the current state.

The status column was last checked on 2026-12-08 with the read-only commands below.

## General

| Setting                             | Value                                     | Status |
| ----------------------------------- | ----------------------------------------- | ------ |
| Visibility                          | public                                    | ✅     |
| Default branch                      | `develop`                                 | ✅     |
| Allow merge commits                 | on                                        | ✅     |
| Allow squash merging                | **off**                                   | ✅     |
| Allow rebase merging                | **off**                                   | ✅     |
| Automatically delete head branches  | on (protected branches are never deleted) | ✅     |
| Always suggest updating PR branches | on                                        | ✅     |
| Discussions                         | off (see [SUPPORT.md](../SUPPORT.md))     | –      |

Re-apply:

```sh
gh repo edit manni2805/fintrack --default-branch develop \
  --enable-merge-commit --enable-squash-merge=false --enable-rebase-merge=false \
  --delete-branch-on-merge --allow-update-branch
```

Check:

```sh
gh api repos/manni2805/fintrack \
  --jq '{default_branch, allow_merge_commit, allow_squash_merge, allow_rebase_merge, delete_branch_on_merge, allow_update_branch}'
```

## Ruleset "protect main and develop"

One ruleset (ID `28970717`, ✅ active) for the branches `main` and `develop`:

| Rule                                  | Value                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Restrict deletions                    | on                                                                                                                 |
| Block force pushes                    | on                                                                                                                 |
| Require a pull request before merging | on, **0 required approvals**, dismiss stale reviews off, code owner review off, require conversation resolution on |
| Allowed merge methods                 | merge commit only                                                                                                  |
| Require status checks to pass         | on, eight CI checks – see [Required status checks](#required-status-checks)                                        |
| Require linear history                | **off** (merge commits are required by Git Flow)                                                                   |
| Require signed commits                | off                                                                                                                |
| Bypass list                           | none                                                                                                               |

The ruleset as JSON is kept in [`github-ruleset.json`](github-ruleset.json), so it can be re-applied with one command.

Re-apply – update the existing ruleset, or create it again if it was deleted:

```sh
gh api --method PUT repos/manni2805/fintrack/rulesets/28970717 --input docs/github-ruleset.json
gh api --method POST repos/manni2805/fintrack/rulesets --input docs/github-ruleset.json
```

Check:

```sh
gh api repos/manni2805/fintrack/rulesets/28970717
```

GitHub adds default parameters to the answer that the JSON file leaves out (`required_reviewers: []`, `require_extra_approval_for_unattributed_changes: true`); they are not differences.

### Required status checks

✅ Active since 2026-12-08. A pull request into `main` or `develop` can only be merged when these jobs of the CI workflow (`.github/workflows/ci.yml`) have passed. All of them come from GitHub Actions (`integration_id` 15368).

| Check               | Job           | Runs on                  |
| ------------------- | ------------- | ------------------------ |
| Pinning check       | `pinning`     | pull requests and pushes |
| Lint                | `lint`        | pull requests and pushes |
| Commit messages     | `commitlint`  | pull requests only       |
| Unit tests          | `test`        | pull requests and pushes |
| Build               | `build`       | pull requests and pushes |
| Diagrams up to date | `diagrams`    | pull requests and pushes |
| Integration tests   | `integration` | pull requests and pushes |
| Docker build        | `docker`      | pull requests and pushes |

Branches do **not** have to be up to date with the base branch before merging (`strict_required_status_checks_policy: false`). This saves CI runs while several pull requests are open; GitHub still reports conflicts, and every push to `develop` runs the full CI again.

The job names are part of the ruleset: rename a job only together with `github-ruleset.json`, and re-apply it in the same step. "Integration tests" and "Docker build" became required on 2026-12-08.

**Open step for the owner:** the job `e2e` with the check "End-to-end tests" runs on pull requests and pushes, but is not required yet. Once it has been stable for a while, add `{ "context": "End-to-end tests", "integration_id": 15368 }` to `required_status_checks` in `github-ruleset.json` in a pull request, re-apply the ruleset with the `PUT` command above after that pull request is merged, and add the row to this table.

## Security

| Setting                         | Value                                                                                                                              | Status                                 |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Private vulnerability reporting | on – referenced by [SECURITY.md](../SECURITY.md) and the issue form config                                                         | ✅                                     |
| Dependabot alerts               | on                                                                                                                                 | ✅                                     |
| Dependabot security updates     | on                                                                                                                                 | ✅                                     |
| Dependency graph                | on                                                                                                                                 | ✅ (always on for public repositories) |
| Secret scanning                 | on                                                                                                                                 | ✅                                     |
| Secret scanning push protection | on                                                                                                                                 | ✅                                     |
| Code scanning                   | CodeQL default setup (since 2026-12-08) – see [Code scanning](#code-scanning)                                                      | ✅                                     |
| Actions: workflow permissions   | read repository contents only                                                                                                      | ✅                                     |
| Actions: create and approve PRs | **not allowed**                                                                                                                    | ✅                                     |
| Actions: allowed actions        | all, but **only pinned by full commit SHA** (`sha_pinning_required`, since 2026-12-08); `pnpm check:pinning` checks the same in CI | ✅                                     |

Re-apply:

```sh
gh api --method PUT repos/manni2805/fintrack/private-vulnerability-reporting
gh api --method PUT repos/manni2805/fintrack/vulnerability-alerts
gh api --method PUT repos/manni2805/fintrack/automated-security-fixes
gh api --method PATCH repos/manni2805/fintrack \
  -f "security_and_analysis[secret_scanning][status]=enabled" \
  -f "security_and_analysis[secret_scanning_push_protection][status]=enabled"
gh api --method PUT repos/manni2805/fintrack/actions/permissions/workflow \
  -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false
gh api --method PUT repos/manni2805/fintrack/actions/permissions \
  -F enabled=true -f allowed_actions=all -F sha_pinning_required=true
```

Check:

```sh
gh api repos/manni2805/fintrack/private-vulnerability-reporting
gh api repos/manni2805/fintrack/vulnerability-alerts --include   # 204 = on, 404 = off
gh api repos/manni2805/fintrack/automated-security-fixes
gh api repos/manni2805/fintrack --jq '.security_and_analysis'
gh api repos/manni2805/fintrack/actions/permissions/workflow
gh api repos/manni2805/fintrack/actions/permissions
```

### Code scanning

✅ CodeQL **default setup** since 2026-12-08: GitHub detects the languages (JavaScript/TypeScript and GitHub Actions), uses the `default` query suite and the `remote` threat model, and analyses every pull request into `main` and `develop`, every push to them, and the whole repository weekly. Results appear under **Security → Code scanning**; the first run found no alerts. There is no workflow file in the repository – GitHub manages the configuration.

The analysis shows up as the checks `CodeQL` and `Analyze (…)` on pull requests. They are not required status checks: a finding is reviewed by the owner, not blocked automatically.

Re-apply:

```sh
gh api --method PATCH repos/manni2805/fintrack/code-scanning/default-setup \
  -f state=configured -f query_suite=default
```

Check:

```sh
gh api repos/manni2805/fintrack/code-scanning/default-setup
gh api "repos/manni2805/fintrack/code-scanning/alerts?state=open" --jq length
```

## Labels

The bug and feature request forms use `bug` and `enhancement`; the question and contact form sets no label (✅ both present, GitHub defaults).

## Community files

GitHub links these files from the repository's community profile:

- [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md), [CONTRIBUTING.md](../CONTRIBUTING.md), [SECURITY.md](../SECURITY.md), [SUPPORT.md](../SUPPORT.md)
- [`.github/CODEOWNERS`](../.github/CODEOWNERS), [`.github/pull_request_template.md`](../.github/pull_request_template.md), the issue forms in [`.github/ISSUE_TEMPLATE/`](../.github/ISSUE_TEMPLATE/)
