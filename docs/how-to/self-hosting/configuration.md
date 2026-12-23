# Configure FinTrack

FinTrack is configured with environment variables in `.env` (read by Docker Compose) and secret files in `./secrets/`. The full list with defaults and rules is the [configuration reference](../../reference/configuration.md); this guide explains the decisions you make as a self-hoster. After changing `.env`, run `docker compose up -d` again. If you changed only a file in `secrets/`, run `docker compose restart api`: the API reads the files when it starts, and Compose does not notice a new content. `secrets/db_password` is different: PostgreSQL takes it only when it creates the database, so changing the file later locks FinTrack out.

If a value is invalid, the API does not start: `docker compose logs api` lists every problem by variable name (never the value).

## Where values go

| Kind                                                                        | Where                                           | Example                                |
| --------------------------------------------------------------------------- | ----------------------------------------------- | -------------------------------------- |
| Settings                                                                    | `.env` (copy of `.env.example`)                 | `APP_URL=https://fintrack.example.org` |
| Secrets: database password, pepper, SMTP password, private key for Web Push | files in `./secrets/`, passed as Docker secrets | `secrets/pepper`                       |

Never put a secret into `.env` or `compose.yaml`: they end up in `docker inspect` output and shell histories. The API reads `X_FILE` for every variable `X`; `compose.yaml` already points `DATABASE_PASSWORD_FILE`, `PEPPER_FILE`, `SMTP_PASSWORD_FILE` and `VAPID_PRIVATE_KEY_FILE` at the secret files. Keep `secrets/` at mode `700` and the files at `644` (the containers' non-root users must read them).

## Public address (`APP_URL`)

`APP_URL` is the address users type, e.g. `https://fintrack.example.org`: `https`, no path. FinTrack builds links in mails from it (never from the `Host` header) and rejects state-changing requests whose `Origin` differs from it. If FinTrack answers every form with an error, check that `APP_URL` matches the address in the browser exactly, including the port.

## Reverse proxy and client address

FinTrack does not terminate TLS. Your reverse proxy does, and forwards to `web` (`127.0.0.1:8080` by default).

- **Pass:** `Host`, and `X-Forwarded-For` with the client address.
- **Do not remove** the headers FinTrack sends: `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `Origin-Agent-Cluster`, `Cache-Control`.
- **Do not cache** responses below `/api/`.
- **Allow request bodies of at least 2.1 MB**, for uploaded bank logos. Caddy and Traefik have no limit by default; nginx has 1 MB: set `client_max_body_size 3m;`. FinTrack itself refuses larger ones.
- `WEB_BIND_ADDRESS` stays `127.0.0.1` when the proxy runs on the same host. Set it to an address of the host only if the proxy runs elsewhere, and then firewall the port so that only the proxy reaches it.

**Client address.** Rate limits and the audit log need the real client address. `web` takes it from `X-Forwarded-For` **only** when the request comes from an address in `TRUSTED_PROXIES`; from any other peer the header is ignored, so nobody can fake an address by sending the header. `web` then passes exactly that one address to the API, which trusts only `web` ([ADR 0020](../../adr/0020-client-address-and-rate-limits.md)).

What to put into `TRUSTED_PROXIES` (comma-separated addresses or CIDR ranges):

| Your reverse proxy                                                 | `TRUSTED_PROXIES`                           |
| ------------------------------------------------------------------ | ------------------------------------------- |
| on the same host, connecting to `127.0.0.1:8080`                   | `10.91.80.1`                                |
| on another machine                                                 | that machine's address, e.g. `192.168.1.10` |
| none (clients connect directly – not recommended, there is no TLS) | empty                                       |

Docker hands connections to a published port on `127.0.0.1` through the gateway of the `frontend` network, so `web` sees the gateway, not `127.0.0.1`. `compose.yaml` fixes that network to `10.91.80.0/24` with the gateway `10.91.80.1`. If this range collides with one of your networks, change `networks.frontend.ipam` in a `compose.override.yaml` and use the new gateway.

Only list your proxy: anything in `TRUSTED_PROXIES` can choose the client address FinTrack records. `web` refuses to start with an entry that would trust everyone or a huge range (`0.0.0.0/0`, `::/0`, IPv4 ranges shorter than `/8`, IPv6 ranges shorter than `/16`) or that is not an address; `docker compose logs web` names the entry. With an empty list `web` logs a warning at start: every request then counts as coming from your proxy, so all users share one rate limit.

If your proxy is behind another proxy (e.g. a CDN), list both; `web` takes the rightmost address that is not trusted.

**Check it.** Sign in as the administrator and open **Administration** → **Status and configuration**. “Your detected address” has to be the address of your own device, not the one of the proxy. The warning “IP check has no effect” means that every request comes from the gateway of the `frontend` network: the proxy on the same host is missing in `TRUSTED_PROXIES`. A missing proxy on another machine is not recognised, so compare the address. If you open FinTrack on the server itself, past the proxy, the warning is a false alarm.

**Rate limits.** Per client address, sign-in allows 20 attempts and setup 10 attempts per 15 minutes, and 30 new browser sessions may start per 15 minutes; per account and address, sign-in slows down after 5 attempts in a minute and 10 in 15 minutes, and an account accepts at most 100 attempts an hour from all addresses together (all limits: [API reference](../../reference/api.md#rate-limits)). A refused request tells the browser how long to wait; nothing needs to be unlocked by hand, and attempts from one address never block a user at another. If `TRUSTED_PROXIES` is wrong, all users share the proxy's address and therefore these limits.

## Registration

`REGISTRATION_MODE` (`open`, `invite`, `closed`; default `invite`) and `HOUSEHOLD_INVITE_SIGNUP` (`true`/`false`; default `false`) are **initial values** ([ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md)): FinTrack stores them in the database on the first start. **Changing the variables later has no effect.** From then on the administrator changes both values in FinTrack: **Administration** → **Sign-up**. A change works at once, without a restart, and is recorded in the audit log.

- `open`: anyone who can reach FinTrack can create an account.
- `invite` (recommended): new accounts only with an invitation from the administrator: **Administration** → **Sign-up** → **Create invitation**, or a command on the server ([how-to](password-reset-without-mail.md#invite-a-new-user)).
- `closed`: no new accounts, not even with an invitation to FinTrack. Such an invitation does not end; it works again if the mode changes back while it is valid.

`HOUSEHOLD_INVITE_SIGNUP=true` lets a household invitation create a new account even in `invite` or `closed` mode (in `open` it changes nothing). **Security note:** with `true`, every household member can effectively bring new users onto your instance. Leave it `false` unless you trust every member of every household with that.

## Two-factor sign-in

`AUTH_LOCAL_MFA` (`optional`, `required`; default `optional`) decides whether every user needs an authenticator app to sign in. It is read at every start, not stored. Read [Two-factor sign-in](two-factor-sign-in.md) before you change it.

## Mail (SMTP)

Mail is optional ([ADR 0001](../../adr/0001-optional-smtp-mail.md)). Without `SMTP_HOST`, FinTrack runs without mail: invitation links are copied by hand, and password resets use a link created by the instance admin ([Invite people and reset passwords without mail](password-reset-without-mail.md)). Mail is enabled exactly when `SMTP_HOST` is set.

```dotenv
SMTP_HOST=smtp.example.org
SMTP_PORT=587
SMTP_TLS_MODE=starttls
SMTP_USER=fintrack@example.org
SMTP_FROM=FinTrack <fintrack@example.org>
```

Put the password into `secrets/smtp_password` (without it, leave `SMTP_USER` empty too). `SMTP_TLS_MODE`: `starttls` (port 587, upgrade required), `implicit` (port 465) or `none`. `none` sends mail and the SMTP password unencrypted: it is acceptable only for a relay on the same host or in a network you control (such as Mailpit in development), never across the internet. The API logs a warning at every start while it is set. Without `SMTP_HOST`, leave every other `SMTP_*` variable unset and `secrets/smtp_password` empty, also when you turn mail off again; the API refuses half a configuration. `SMTP_FROM` must be exactly one address. With TLS the server's certificate is verified (TLS 1.2 or newer); with `starttls` a server that does not offer STARTTLS gets no mail at all.

What changes when `SMTP_HOST` is set:

- "Forgot password" (A04) asks for the e-mail address and mails a reset link that works for 30 minutes. The page answers the same for every address. The CLI command `reset-link` keeps working (24 hours) – for users who no longer receive their mail.
- Managers of a household can invite by e-mail: the invitation is bound to that address and its link is only mailed, never shown. "By link" stays available.
- If the SMTP server refuses a mail, the API logs `Mail delivery failed` with an `errorCode` (no address). An invitation then answers with an error and is not created; a reset request looks successful to the user, so check the log when someone says no mail arrived.

**Check it.** Sign in as the administrator, open **Administration** → **Status and configuration** and choose **Send me a test mail**. It goes to your own address, at most 5 an hour. It fails if the mail server does not take the mail. The cause is in the log of the API (`docker compose logs api`, `errorCode`): `EAUTH` means user or password, `EDNS`, `ECONNECTION`, `ESOCKET` or `ETIMEDOUT` host, port or `SMTP_TLS_MODE`, `ETLS` a server without STARTTLS. If it succeeds and nothing arrives, look into the spam folder and the log of the mail server.

To try the settings safely, point FinTrack at [Mailpit](https://mailpit.axllent.org) first: `compose.dev.yaml` starts it on `127.0.0.1:1025` (SMTP, `SMTP_TLS_MODE=none`) with a web UI on <http://localhost:8025> that catches every mail ([development guide](../../development.md)). Use addresses under `example.test` while you test.

## Web Push

Optional: notifications on the lock screen, through the push services of Google, Mozilla, Apple and Microsoft. [Set up Web Push](web-push.md) says how, and what leaves your server.

## Pepper and its rotation

The pepper (`secrets/pepper`, 32–1024 characters) is mixed into every password hash and never stored in the database ([ADR 0012](../../adr/0012-passwords-and-sessions.md)). The key that encrypts the secrets of authenticator apps is derived from it too ([ADR 0024](../../adr/0024-mfa-for-local-sign-in.md)). A database dump alone is therefore useless for cracking passwords – and **without the pepper no password works**. [Back it up](backup-and-restore.md), if you can in another place than the database dump, and restore a dump only together with the pepper (and `PEPPER_ID`) that were in use when it was made.

Create it once, before the first start (the [installation guide](install.md#2-create-the-secrets) does this):

```sh
openssl rand -base64 48 | tr -d '\n' > secrets/pepper
```

> **A lost or changed pepper locks every user out.** FinTrack cannot detect a wrong pepper with the same `PEPPER_ID`: every sign-in simply fails. If the pepper is lost, every user needs a password reset: create the links with the [CLI](password-reset-without-mail.md#reset-a-forgotten-password). Never replace `secrets/pepper` except as part of the rotation below.

At every start the API logs how many users have a hash with a pepper id that is neither `PEPPER_ID` nor `PEPPER_PREVIOUS_ID`; those users cannot sign in until their password is reset. It logs the same for the secrets of authenticator apps; those users need a [recovery code or `mfa-reset`](two-factor-sign-in.md).

To rotate it (e.g. after the file may have leaked):

1. Copy `secrets/pepper` to `secrets/pepper_previous`.
2. Write a new pepper to `secrets/pepper`.
3. In `.env`, raise `PEPPER_ID` (e.g. from `1` to `2`).
4. Create `compose.override.yaml` next to `compose.yaml` (Compose reads it automatically; it is yours, updates never touch it):

   ```yaml
   services:
     api:
       environment:
         PEPPER_PREVIOUS_FILE: /run/secrets/pepper_previous
         PEPPER_PREVIOUS_ID: '1' # the old PEPPER_ID
       secrets:
         - pepper_previous
   secrets:
     pepper_previous:
       file: ./secrets/pepper_previous
   ```

5. `docker compose up -d`. Users are moved to the new pepper when they sign in.
6. Once every user has signed in (or after a period you choose; whoever did not sign in with the authenticator app by then needs a recovery code or [`mfa-reset`](two-factor-sign-in.md#a-user-lost-the-phone)), delete `compose.override.yaml` and `secrets/pepper_previous` and run `docker compose up -d` again.

`PEPPER_PREVIOUS*` and `PEPPER_PREVIOUS_ID` must be set together, with an id and a value different from the current ones.

## Logs

`LOG_LEVEL` (default `info`) sets the API's verbosity. The API writes one JSON line per event to stdout; each request is logged with method, route pattern (no IDs or query), status and duration. Logs never contain cookies, tokens, passwords, the pepper, request bodies or client addresses; properties named like session ids, e-mail addresses, IBANs, amounts, IP addresses, keys, credentials or hashes are masked. An unexpected error is logged at level `error` with its name, the SQLSTATE of a database error and its stack frames – never its message, which can quote values of the request. An expected `503` (the PDF export is busy, or an invitation mail could not be sent) is logged at level `warn` as `Answered with an expected server error` with `status` and `errorCode` only. `web` logs time, method, path, status, size and duration – no addresses, no query strings, no user agent.

## Container hardening

You do not need to configure this; it is listed so you can check it. Every container runs as a non-root user with a read-only root filesystem, `no-new-privileges` and no Linux capabilities. PostgreSQL is on an internal network without a route to the outside and publishes no port; only `web` publishes one, on `127.0.0.1` by default. Images are pinned by digest.
