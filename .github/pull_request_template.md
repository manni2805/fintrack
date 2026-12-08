## Summary

<!-- Why is this change needed, and what does it change? Link issues with "Closes #…". -->
<!-- Never paste real financial or personal data (account numbers, balances, tax IDs, names, e-mail addresses, tokens) – not in the text, not in screenshots, not in logs. -->

## Definition of Done

<!-- Tick honestly. Write "n/a" behind items that do not apply, and name checks that do not exist yet. -->

- [ ] **Tests first** – new behaviour was written test-first (red → green → refactor); every commit is green
- [ ] **Checks** – `pnpm lint`, `pnpm test` and `pnpm build` are green, plus the checks that exist: `pnpm check:pinning`, `pnpm test:integration`, `pnpm test:e2e`, `pnpm docs:diagrams:check`, Docker build
- [ ] **Household isolation** – every new or changed endpoint is tested for success, validation errors, unauthenticated access and access from another household, which answers 404 and changes nothing
- [ ] **Security baseline** – CLAUDE.md rule 8 holds: amounts in integer cents, CSRF protection, input validation, no secrets and no personal data or amounts in logs; security decisions are listed below with their ADR
- [ ] **Pane conformance** – UI changes are checked against the Pane brand book and component docs and compared with the screen catalogue (result below), or n/a
- [ ] **Texts** – new user-visible texts exist in German and English, or n/a
- [ ] **Docs** – arc42 sections, ADRs (MADR), Diátaxis pages for users and self-hosters, screen descriptions and API reference are updated in this PR, or n/a
- [ ] **Diagrams** – changed `.d2` files are re-rendered (`pnpm docs:diagrams`), or n/a
- [ ] **CHANGELOG** – `Unreleased` has an entry, including notes for self-hosters (migrations, environment variables, breaking changes)
- [ ] **Breaking change?** – no / yes: `!` in the commit, `BREAKING CHANGE:` footer and notes for self-hosters below
- [ ] **Pinning** – new or updated dependencies, actions and images are pinned exactly, or n/a
- [ ] **Review** – the `pr-reviewer` agent reviewed the branch; findings are addressed

## Security decisions

<!-- Security decisions taken in this PR, each with its ADR, or "none". -->

## Pane conformance

<!-- Output of the pane-conformance check including Pane candidates, or "n/a – no UI change". -->

## Notes for self-hosters

<!-- Database migrations, new or changed environment variables (also in .env.example), breaking changes and manual steps – or "none". -->

## Open questions

<!-- Product, security or architecture questions for the owner, or "none". -->
