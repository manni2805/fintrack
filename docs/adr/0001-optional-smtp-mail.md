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
- Without mail: an invitation shows its link once after creation with "Copy link"; a password reset link is created by the instance admin (`POST /api/admin/users/:id/password-reset-link`) or by a CLI command in the `api` container. Both print the link once; only its hash is stored ([ADR 0012](0012-passwords-and-sessions.md)). Built so far (2026-12-10): the CLI commands `reset-link <email>` and `invite [--email <address>]` (`docker compose exec api node dist/cli.js …`, [how-to](../how-to/self-hosting/password-reset-without-mail.md)); the admin endpoint and reset by mail follow.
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
- **Header injection:** `SMTP_FROM` must be exactly one address (`fintrack@example.org` or `FinTrack <fintrack@example.org>`; lists, groups and quoted names are refused at start). Recipients are addresses validated by the DTOs or the stored account address; recipient and subject are checked once more to be a single line before sending, and subjects are fixed texts without user input.
