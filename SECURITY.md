# Security policy

FinTrack stores financial and personal data: savings goals, account balances, tax exemption orders and the members of shared households. We take reports about its security seriously and thank everyone who reports a problem responsibly.

## Supported versions

FinTrack is in pre-release (`0.x`) and has no release yet. Only the **latest released version** receives security fixes; fixes are not backported to older releases. From 1.0.0 on, the latest minor version of the current major version is supported.

| Version              | Supported |
| -------------------- | --------- |
| latest `0.x` release | ✅        |
| older `0.x` releases | ❌        |
| unreleased `develop` | ❌        |

## Reporting a vulnerability

Please **do not** open a public issue, discussion or pull request for a security problem.

Report it privately through GitHub: on the repository page, go to **Security → Report a vulnerability** (private vulnerability reporting), or open <https://github.com/manni2805/fintrack/security/advisories/new>.

Please include:

- the affected version and how FinTrack is deployed (the documented Docker Compose setup or something else);
- the affected part: screen, API endpoint, container or configuration;
- a description of the problem and its impact, for example which data another user or household could read or change;
- steps or a minimal example to reproduce it.

**Never include real financial or personal data** – no real account numbers or IBANs, balances, tax IDs, names, e-mail addresses, session cookies or tokens of real users. Reproduce the problem with test data on a test instance. If the problem exposed real data, describe the kind of data, not the data itself.

## What happens next

FinTrack is maintained by one person, so the timeline is a goal, not a guarantee:

1. **First answer:** we aim to reply within 14 days: the report is received, a question, or why it is not a vulnerability.
2. **Fix:** once the problem is confirmed, the fix is prepared in a temporary private fork of the security advisory, so it does not become public before the release.
3. **Release:** the fix ships as a hotfix release whose notes tell self-hosters what to do, and the advisory is published, with a CVE if it warrants one. Reporters are credited unless they prefer not to be.

Low-severity issues that do not affect a released version, for example in development-only dependencies, may be fixed in the open through a normal pull request.

Please give us time to release a fix before you disclose the problem publicly.

## Scope

In scope:

- the **web app** (the Angular PWA, including its service worker and offline cache);
- the **API** (the NestJS backend, including its CLI commands);
- the **documented Docker Compose deployment**: the published images, the Compose file and the documented configuration and defaults.

Relevant reports include, for example: access to the data of another household or user, flaws in sign-in, sessions, password reset or invitations, cross-site request forgery, cross-site scripting or injection, formula injection in CSV exports, personal or financial data in logs, and containers that run with more privileges than documented.

Out of scope:

- the infrastructure of a self-hosted instance that FinTrack does not ship: reverse proxy, TLS, host system, network, backups and mail server;
- deployments that change the documented setup in a way that weakens it;
- problems in the [Pane](https://github.com/manni2805/pane) design system – report them in the Pane repository; we follow up in FinTrack;
- denial of service by sheer volume (missing rate limits on sign-in, password reset or invitations are in scope), social engineering and attacks that need physical access to a device.

## For self-hosters

Keep your instance on the latest release: security fixes reach you only through updates. To be notified, watch the repository for **releases** (Watch → Custom → Releases) and read the notes for self-hosters in the [changelog](CHANGELOG.md) before every update.
