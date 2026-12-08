# 0009 – License AGPL-3.0-or-later

- Status: accepted
- Date: 2026-12-08
- Deciders: the owner

## Context and problem statement

FinTrack started under Apache-2.0. It is a network application: people use it through a browser, and most installations will never distribute the software. Which license keeps modified versions open?

## Considered options

1. Apache-2.0 (permissive)
2. GPL-3.0-or-later
3. AGPL-3.0-or-later

## Decision outcome

Chosen option: "AGPL-3.0-or-later" (changed on 2026-12-08, before any release), because only the AGPL closes the **network-use gap**: with Apache-2.0 anyone may run a closed, modified FinTrack as a service, and the GPL only requires source when the software is _distributed_, which a hosted web app never is. AGPL section 13 requires that users who interact with a modified version over a network can get its source.

- **Dependencies** must be compatible: MIT, ISC, BSD, Apache-2.0, LGPL and OFL (fonts) are fine; anything else is checked and reported before it is added. Pane stays Apache-2.0 and is used as a dependency; its bundled Geist fonts stay OFL-1.1 (see `NOTICE`).
- **Source link in the app:** the web app offers every user a link to the source code of the running version (Settings → About, planned). The link points to the repository and the version tag; self-hosters who modify FinTrack must point it to their own source. The URL is part of the build configuration so a modified build can change it.
- Bank logos are trademarks with their own licenses and never enter the repository.

### Consequences

- Good: improvements by hosted forks come back to users.
- Bad: some companies avoid AGPL code; irrelevant for a home-lab app.
- Bad: every new dependency needs a license check.

## More information

- `LICENSE`, `NOTICE`, `README.md` → License
