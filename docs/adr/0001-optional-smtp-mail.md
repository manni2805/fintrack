# 0001 – E1: Optional SMTP, no own mail server

- Status: accepted
- Date: 2026-12-07
- Deciders: the owner

## Context and problem statement

FinTrack sends mail for two things: household invitations and password reset. A home lab often has no mail delivery, and running a mail server is out of scope for a saving app. How does FinTrack send mail, and how does it work without it?

## Considered options

1. Mandatory SMTP configuration
2. A bundled mail server
3. Optional SMTP through environment variables, with a fallback that needs no mail

## Decision outcome

Chosen option: "optional SMTP", because it keeps the stack small and works in every home lab.

- SMTP is configured by environment variables (host, port, TLS mode, user, password or password file, sender address). Without them, mail is off and `GET /api/config` reports `mailEnabled: false`.
- Without mail: an invitation shows its link once after creation with "Copy link"; a password reset link is created by the instance admin (`POST /api/admin/users/:userId/password-reset-link`) or by a CLI command in the `api` container. Both print the link once; only its hash is stored ([ADR 0012](0012-passwords-and-sessions.md)). Built so far: the CLI commands `reset-link <email>` and `invite [--email <address>]` (`docker compose exec api node dist/cli.js …`, [how-to](../how-to/self-hosting/password-reset-without-mail.md)); with SMTP, reset by mail and household invitations by e-mail (2026-12-12). The admin endpoint follows.
- Links are always built from `APP_URL`, never from the `Host` header.
- Mail texts exist in German and English. A reset mail uses the recipient's `user_preferences.language_code`; an invitation mail uses the inviter's language, because the invitee may have no account.
- Development uses Mailpit in the Compose development profile; tests read mails through the Mailpit API.

### Consequences

- Good: no extra service; works offline from the internet; no deliverability problems for self-hosters.
- Good: the reset and invitation flows are tested in both modes (with SMTP and without).
- Bad: without SMTP the instance admin must hand out reset links by another channel.
- Bad: e-mail addresses cannot be verified without SMTP, so features that rely on a verified address (reset by mail, e-mail change confirmation) are only available with SMTP.

## More information

- Screens: [A04](../reference/screens/A04-forgot-password.md), [B20](../reference/screens/B20-invite-person.md), [B21](../reference/screens/B21-invitation.md)
- API: [api.md → Mail](../reference/api.md#mail)

## Implementation notes (2026-12-12, mail slice)

Details within the decision above, decided while building mail delivery:

- **Library:** [nodemailer](https://nodemailer.com) 10.6.3 (license MIT-0, no dependencies, ships its own types, maintained since 2010), pinned exactly like every dependency. It is only used for its SMTP transport; FinTrack builds the messages itself (plain text).
- **TLS per `SMTP_TLS_MODE`:** `starttls` requires the STARTTLS upgrade – a server that does not offer it fails the delivery instead of receiving the mail in plain text (`requireTLS`); `implicit` uses TLS from the first byte; `none` never upgrades, even if the server offers it (a relay on the same host, Mailpit). Whenever TLS is used the certificate is verified and TLS 1.2 is the minimum. The library's logger is off (it would write addresses and message parts, [ADR 0019](0019-structured-logging-without-personal-data.md)).
- **Authentication** only with `SMTP_USER` and `SMTP_PASSWORD` together (otherwise none). Connection, greeting and socket timeouts are 10, 10 and 20 seconds, so a stuck server cannot hold a request for minutes.
- **Header injection:** `SMTP_FROM` must be exactly one address (`fintrack@example.org` or `FinTrack <fintrack@example.org>`; lists, groups and quoted names are refused at start). Recipients are addresses validated by the DTOs or the stored account address; recipient and subject are checked once more to be a single line before sending, and subjects are fixed texts without user input. Display and household names appear only in the plain-text body, on one line; placeholders are filled in one pass. No HTML part, so there is nothing to escape.
- **Texts** live in `packages/shared/src/mail.ts` (German and English). Language: reset mail – the recipient's `language_code`, then the request's `Accept-Language`, then English; invitation mail – the language of the admin who sends it (creates or renews), then `Accept-Language`, then English. The invitation mail also names that admin.
- **Reset by mail** (`POST /api/auth/password/forgot`): every valid address answers `204` at once; looking up the account, creating the link and sending run after the response (`BackgroundTasks`), so neither the answer nor its timing reveals whether an account exists – no dummy work is needed. At most 4 background tasks run at once (one SMTP connection each) and up to 100 wait; beyond that a request is dropped and logged by task name only, and the client still sees `204` – the rate limits bound a single client, the cap bounds many. A task joins the queue only after its request handler has returned, and on shutdown the API waits for the running tasks only (queued ones are dropped and counted in the log), so it stops within the container's grace period. The link lives 30 minutes ([ADR 0012](0012-passwords-and-sessions.md)) and replaces the account's older unused link **requested by mail** (A04: "a new request invalidates older links"), but never a link the admin or the CLI made (owner decision on PR 25: otherwise anyone who knows the address could invalidate a link the admin handed out, up to 3 times an hour). Using either link deletes the other. The mail goes to the **stored** address of the account, never to the address as typed. Limits: 10 per 15 minutes per client address and 3 per hour per address as typed, counted for unknown addresses too, so a `429` reveals nothing either; together they bound the mails an account receives and how often its mailed link can be replaced by someone else. A failed delivery is logged without address or link and the client still sees `204`. Without SMTP the endpoint answers `400` with `email: MAIL_DISABLED` for every address. Audit: `auth.password.resetRequested` (client address, whether an account was found – never the address typed) and `auth.password.resetLinkCreated` with origin `self`.
- **Household invitations by e-mail** (B20, B21): bound to the normalised address and mailed; the link is **never** returned to the admin (`link: null`), because B20/B21 show "Copy link" only for link invitations and the address binding is the point of this kind. The mail is sent **after** the transaction that creates or renews the invitation has committed, so neither a database connection nor the household row lock waits for the SMTP server (sending inside the transaction could exhaust the connection pool with a few parallel invitations and stall the whole API). As a second guard the pool of 10 connections has an acquire timeout of 10 s (`connectTimeoutMS`): a request that cannot get a connection fails with `500` instead of waiting forever. If the delivery fails, a short second transaction undoes it – the new invitation is deleted, or a renewal gets its old token and expiry back (only if nothing changed meanwhile) – and records `invitation.household.mailFailed`; the admin gets `503 MAIL_DELIVERY_FAILED` without details, even if the undo itself fails (logged without data; the admin can revoke the invitation). Between commit and undo the new link exists but was never delivered, and a renewed invitation's old link does not work for that moment. A limit of 5 invitation mails per hour per recipient address, from all households together, keeps FinTrack from being used to flood an address, and a limit of 50 invitation mails per hour for the whole instance bounds what leaves the instance's address at all (owner decision on PR 25: with open registration anyone can send mails carrying a household and admin name they chose); both are counted before any transaction opens and answer `429 RATE_LIMITED`. Renewing an e-mail invitation without SMTP answers `400` with `email: MAIL_DISABLED`.
- **Verified address** (owner decision on PR 25): `app_user.email_verified_at` is set, if still empty, when a mailed link proves the address – a reset link requested by mail (`self`) is used, or an e-mail household invitation is accepted by its account (A05 or sign-up; both require the bound address). Admin and CLI reset links and link invitations prove nothing about the address and leave it unchanged. Nothing depends on the flag yet.
- **Logging:** the mail service logs a failed delivery with the kind of mail, the library's error code and the SMTP response code only – never the message, which can quote the address. The `503` that follows is an expected answer: the error filter logs it as a warning with status and code only ([ADR 0019](0019-structured-logging-without-personal-data.md)).
- **Tests** run every flow against PostgreSQL and Mailpit (Testcontainers, image by digest from `compose.dev.yaml`) and without SMTP; mails are read through the Mailpit API.
- **Notices of the administration** (added on 2026-12-22, [ADR 0030](0030-instance-administration.md#the-limit-of-the-role)): a person gets a mail when the administrator created a password link for them or removed their second factor. It is sent as a background task after the commit, in the recipient's language and without a link; a failed delivery is only logged.
- **Test mail** (added on 2026-12-22, [ADR 0030](0030-instance-administration.md#the-status)): the administrator sends a fixed text to the own stored address, to try the settings. The request waits for the delivery and says whether the mail server took the mail; `503 MAIL_DELIVERY_FAILED` without the cause, which is in the log.
- **Not mailed:** app invitations (`invite --email` and `POST /api/admin/invitations`) print or return their link: neither api.md nor ADR 0010 asks to mail them.
