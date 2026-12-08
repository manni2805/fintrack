# GitHub settings

Settings of the repository `manni2805/fintrack` that the rules in [CLAUDE.md](../CLAUDE.md) and [CONTRIBUTING.md](../CONTRIBUTING.md) rely on. This page records them so that they can be checked and re-applied.

The owner is the only maintainer and cannot approve their own pull requests, so protection works through **required pull requests, resolved conversations and (soon) green checks**, not approvals.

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
| Require status checks to pass         | **not yet** – see [Required status checks](#required-status-checks)                                                |
| Require linear history                | **off** (merge commits are required by Git Flow)                                                                   |
| Require signed commits                | off                                                                                                                |
| Bypass list                           | none                                                                                                               |

The ruleset as JSON:

```json
{
  "name": "protect main and develop",
  "target": "branch",
  "enforcement": "active",
  "conditions": {
    "ref_name": {
      "include": ["refs/heads/main", "refs/heads/develop"],
      "exclude": []
    }
  },
  "rules": [
    {
      "type": "deletion"
    },
    {
      "type": "non_fast_forward"
    },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": true,
        "allowed_merge_methods": ["merge"]
      }
    }
  ]
}
```

Re-apply: save the JSON to a file **outside the repository**, for example `ruleset.json`, then update the existing ruleset – or create it again if it was deleted:

```sh
gh api --method PUT repos/manni2805/fintrack/rulesets/28970717 --input ruleset.json
gh api --method POST repos/manni2805/fintrack/rulesets --input ruleset.json
```

Check:

```sh
gh api repos/manni2805/fintrack/rulesets/28970717
```

GitHub adds default parameters to the answer that the JSON above leaves out (`required_reviewers: []`, `require_extra_approval_for_unattributed_changes: true`); they are not differences.

### Required status checks

> **To be added after the CI pull request.** The CI workflows are introduced in a separate pull request. Once they run on `develop`, their job names are added here and to the ruleset as a `required_status_checks` rule (branches must be up to date, every check from GitHub Actions, `integration_id` 15368), and the JSON above is updated.

| Check | Workflow |
| ----- | -------- |
| _tbd_ | _tbd_    |

## Security

| Setting                         | Value                                                                                                      | Status                                 |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Private vulnerability reporting | on – referenced by [SECURITY.md](../SECURITY.md) and the issue form config                                 | ✅                                     |
| Dependabot alerts               | on                                                                                                         | ✅                                     |
| Dependabot security updates     | on                                                                                                         | ✅                                     |
| Dependency graph                | on                                                                                                         | ✅ (always on for public repositories) |
| Secret scanning                 | on                                                                                                         | ✅                                     |
| Secret scanning push protection | on                                                                                                         | ✅                                     |
| Code scanning                   | CodeQL default setup                                                                                       | planned                                |
| Actions: workflow permissions   | read repository contents only                                                                              | ✅                                     |
| Actions: create and approve PRs | **not allowed**                                                                                            | ✅                                     |
| Actions: allowed actions        | all; pinning by commit SHA is enforced by `pnpm check:pinning`, not by GitHub (`sha_pinning_required` off) | ✅                                     |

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

### Code scanning (planned)

CodeQL default setup for JavaScript/TypeScript and GitHub Actions, on pull requests and weekly. It is enabled once the CI pull request is merged; this section then gets its status and the command.

## Labels

The bug and feature request forms use `bug` and `enhancement`; the question and contact form sets no label (✅ both present, GitHub defaults).

## Community files

GitHub links these files from the repository's community profile:

- [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md), [CONTRIBUTING.md](../CONTRIBUTING.md), [SECURITY.md](../SECURITY.md), [SUPPORT.md](../SUPPORT.md)
- [`.github/CODEOWNERS`](../.github/CODEOWNERS), [`.github/pull_request_template.md`](../.github/pull_request_template.md), the issue forms in [`.github/ISSUE_TEMPLATE/`](../.github/ISSUE_TEMPLATE/)
