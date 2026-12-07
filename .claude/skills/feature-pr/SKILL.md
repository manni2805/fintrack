---
name: feature-pr
description: Finish a feature branch and open its pull request into develop – Definition of Done, review, Pane conformance, filled PR body. Use when a feature branch is complete.
disable-model-invocation: true
---

# Feature pull request

Rules: CLAUDE.md rules 1, 3, 6, 7, 8, 9, 10 and the Definition of Done.

1. **Up to date.** The branch is a `feature/*` branch created from `develop`. If `develop` moved on, merge it into the branch with a merge commit (`git merge --no-ff origin/develop`; this asks for approval) – never rebase.
2. **Definition of Done.** Run every check that exists: `pnpm install --frozen-lockfile`, `pnpm check:pinning`, `pnpm lint`, `pnpm test`, `pnpm test:integration`, `pnpm test:e2e`, `pnpm build`, `pnpm docs:diagrams:check`, and the Docker build once a Dockerfile exists. All green. Name every check that does not exist yet.
3. **Tests.** New behaviour was written test-first; the red-phase evidence is in the report. Every new endpoint has a test for access from another household (rule 8).
4. **Docs and changelog.** Updated in this PR (rule 10): screen descriptions in `docs/reference/screens/`, data model and API reference, arc42 sections, ADRs (every security decision has one), Diátaxis pages for users and self-hosters. `CHANGELOG.md` → `Unreleased` has entries; migrations, new or changed environment variables and breaking changes are listed under "Notes for self-hosters". Changed diagrams are re-rendered.
5. **Review.** Run the `pr-reviewer` agent on the branch against `develop`. Fix its blocking findings or explain in the PR why not.
6. **Conformance.** For UI changes run the `pane-conformance` skill; keep its section, including Pane candidates, for the PR body.
7. **Write the PR body** in English to a file outside the repository, following `.github/pull_request_template.md` (if the template does not exist yet, use these sections):
   - title in Conventional Commit form, e.g. `feat(goals): add savings goal list`;
   - summary (why, what), linked issues;
   - Definition of Done checklist with honest ticks; checks that do not exist yet are named;
   - reviewer verdict and the Pane conformance section;
   - security decisions taken in this PR with their ADR;
   - notes for self-hosters (migrations, environment variables, breaking changes) or "none";
   - open questions for the owner.
8. **Push and open** – allowed without prior approval for work branches (rule 3):
   `git push -u origin <branch>`, then `gh pr create --base develop --head <branch> --title "…" --body-file <file>`.
9. **Report** to the owner (in German): PR URL, commit list, diff statistics, CI status (`gh pr checks <n>`), open questions.
10. **Merge** only after green CI, the main session's check of the diff and the owner's explicit OK: `gh pr merge <n> --merge` (merge commit; never `--squash` or `--rebase`). A subagent never merges.
