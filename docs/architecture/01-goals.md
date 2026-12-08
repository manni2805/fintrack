# 1 Introduction and goals

FinTrack is a self-hostable, open-source app for saving. People plan savings goals, let savings rates book themselves, keep manually maintained account balances (no online banking) and track their German tax exemption orders (_Freistellungsaufträge_) – alone or together with others in shared households. It runs in a home lab, in German and English, as an installable PWA.

FinTrack is the first app of a collection of everyday apps and the first consumer of the design system Pane (`@manni2805/pane`).

## Requirements overview

- Savings goals with target, due date, repetition and cycles; deposits and withdrawals; savings rates booked by a daily job.
- Accounts with a manually entered balance and a "Check balance" reminder after 30 days.
- Tax exemption per person or couple: orders per bank, usage, annual review (decision E2).
- Households: a private household per user, shared households with roles, permissions and sharing switches; invitations by mail or link.
- Notifications in the app and optionally by Web Push; export as CSV and PDF.
- German and English, switchable at runtime; `de-DE` / `en-GB` formats; currency EUR.
- Self-hosting with Docker Compose; works without a mail server (E1).

The screens are described in [`docs/reference/screens/`](../reference/screens/README.md).

## Quality goals

| Priority | Quality goal             | Meaning for FinTrack                                                                                                              |
| -------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| 1        | **Security and privacy** | Financial data of several people: OWASP ASVS Level 2, strict household isolation, nothing sensitive in logs or on shared devices. |
| 2        | **Correctness of money** | Integer cents end to end; savings rates never booked twice; exemption sums never exceed the allowance.                            |
| 3        | **Ease of self-hosting** | One Compose file, few environment variables, optional SMTP, documented backup and update.                                         |
| 4        | **Usability and a11y**   | Pane's accessibility level (WCAG 2.2 AA), both languages, phone first, read-only offline.                                         |
| 5        | **Maintainability**      | One maintainer with Claude Code: tests first, pinned versions, ADRs, small pull requests.                                         |

## Stakeholders

| Role                                | Expectation                                                                       |
| ----------------------------------- | --------------------------------------------------------------------------------- |
| People saving (household members)   | Clear overview, quick deposits, privacy towards other households.                 |
| Self-hosters and instance admins    | Simple install and update, backups, no mail server required.                      |
| Owner (maintainer)                  | Control over every merge and release; traceable decisions.                        |
| Contributors and Claude Code agents | Binding rules (`CLAUDE.md`), a specification to work from, fast feedback.         |
| Pane                                | A first consumer that reports gaps as Pane candidates instead of rebuilding them. |
