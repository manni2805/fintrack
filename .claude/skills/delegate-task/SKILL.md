---
name: delegate-task
description: Template for the main session to brief a subagent that implements one pull request – goal, files, decisions, Definition of Done, limits and the required final report. Use every time work is handed to an implementing subagent.
argument-hint: '<task>'
---

# Delegate a task: $ARGUMENTS

The main session orchestrates; one subagent implements one pull request (CLAUDE.md "Working with subagents"). The brief is the only context the subagent gets besides `CLAUDE.md` – make it complete, specific and short.

## Before writing the brief

- Cut the task to **one pull request**: one feature slice, one setup step or one fix. Several independent tasks → several subagents, each with its own brief.
- Decide the open product, security and architecture questions **with the owner first**, or list them in the brief as "not to be decided – report back".
- Name the branch: `feature/<short-name>` from `develop` (`release/*` and `hotfix/*` are not delegated). The subagent works in its own git worktree.

## Brief template

Fill in every section; write "none" where nothing applies. Write the brief in English.

```
# Task: <one-line goal>

## Goal
<What the PR achieves and why, in 2–5 sentences. The user-visible or operator-visible result.>

## Context
- Repository: fintrack. Read CLAUDE.md first – it is binding.
- Branch: feature/<short-name>, created from develop, in its own git worktree.
- Specification: <docs/reference/screens/…, data model sections, API sections>
- Decisions and ADRs: <E1–E6 / further decisions / docs/adr/NNNN-…> that apply
- Skills to follow: <new-feature-tdd / new-migration / new-endpoint / pane-conformance / check-pinning / prepare-commit / feature-pr> – read them in .claude/skills/<name>/SKILL.md

## Scope
- Files and folders to create or change: <list>
- Out of scope: <what not to touch, e.g. CLAUDE.md, .claude/settings.json, unrelated refactoring, version bumps>

## Planned commits
<The cut into small commits (CLAUDE.md rule 2: one concern each, about 400 changed lines at most without translation JSON, lockfile and generated files), in order, e.g. "(1) shared types, (2) API client, (3) page A, (4) page B, (5) docs". The subagent may adjust the cut but keeps the size; it commits as it goes, not everything at the end.>

## Definition of Done
- Tests written first; red phase shown in the report, not committed; every commit green, focused and within the size of rule 2.
- New endpoints: tests for success, validation errors, unauthenticated and access from another household (404).
- pnpm lint, pnpm test, pnpm build green, plus the checks that exist (check:pinning, test:integration, test:e2e, docs:diagrams:check, Docker build). Name every script that does not exist yet instead of improvising.
- Texts in German and English; Pane conformance checked for UI changes; Pane candidates listed, not built.
- Docs updated in the same branch (reference, arc42, ADR, Diátaxis, diagrams); CHANGELOG.md → Unreleased, incl. notes for self-hosters.
- pr-reviewer agent run against develop; blocking findings fixed or explained.
- <task-specific acceptance criteria>

## Limits
- Report open product, security and architecture questions instead of deciding them. If a question blocks the work, stop and report.
- Allowed: commits on the work branch (Conventional Commits with body and the Co-Authored-By trailer, via `git commit -F <file outside the repo>`), `git push -u origin <branch>`, `gh pr create --base develop` (only if this brief says to open the PR).
- Never: merge, tag, release, publish, push to main or develop, force-push, rebase shared branches, change repository settings, secrets or `.claude/settings.json`, change global Git config, read or print .env files or secrets, bump pinned versions as a side effect.
- Never bypass permission prompts (no `git -C`, wrappers or aliases).

## Final report (in English, max ~30 lines)
1. Result: done / partly done / blocked – one sentence.
2. Branch, commits (hash + subject + changed lines), PR URL if opened.
3. Red-phase evidence: failing tests per layer before the implementation (names and shortened assertion messages).
4. Test results: each check with pass/fail, and the checks that do not exist yet.
5. Reviewer verdict and how findings were handled.
6. Pane conformance result and Pane candidates (UI tasks).
7. Decisions taken within the brief (with ADR), deviations from the brief and why.
8. Open questions: product / security / architecture – each with options and a recommendation.
```

## After the subagent reports

- Check the report against the Definition of Done; read the diff (`git diff develop...<branch>`) and the CI status (`gh pr checks`).
- Run the `pr-reviewer` agent yourself if the subagent did not, or if the diff changed afterwards.
- Relay to the owner (in German): result, PR, open questions. Merges need the owner's explicit OK.
