# Install FinTrack with Docker Compose

This guide sets up FinTrack on a Linux host of your home lab with Docker Compose: three containers (`web`, `api`, `postgres`) behind your own reverse proxy, which terminates TLS. Every setting is described in the [configuration guide](configuration.md) and the [configuration reference](../../reference/configuration.md).

> **Finish the setup before anyone else can reach FinTrack.** While no user exists, whoever opens FinTrack first creates the instance admin ([ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md)). Make FinTrack reachable from the internet (DNS, port forwarding, a public reverse proxy route) only after you created the admin account.

> **FinTrack has no release yet.** Until 0.1.0 you run the branch `develop`. It is good for trying FinTrack out, but it changes often, it can break, and there is no promise that an update works. Make a [backup](backup-and-restore.md) before every [update](update.md).

## Requirements

- Docker Engine 24 or newer with the Compose plugin (`docker compose version`).
- A reverse proxy with a TLS certificate for the name users will open, e.g. `fintrack.example.org` (Caddy, Traefik, nginx …). FinTrack itself does not terminate TLS and requires `https` in `APP_URL`. The certificate must be [valid on every device](#a-name-and-a-certificate-that-phones-accept).
- Git, to fetch the source. The images are built on your host; the build needs about 1 GB of free memory.

FinTrack needs PostgreSQL 15 or newer; the Compose file brings PostgreSQL 18. No service other than `web` publishes a port.

### A name and a certificate that phones accept

Phones and computers must open FinTrack by a name, over HTTPS, with a certificate they trust. Clicking a certificate warning away is not enough:

- The session cookie has the prefix `__Host-`; browsers keep it only over HTTPS.
- Browsers run the service worker, which keeps the app on the device, only with a valid certificate.

The easiest way is a name in a domain you own, with a certificate from a public authority such as Let's Encrypt. FinTrack does not have to be reachable from the internet for that: with the DNS challenge (DNS-01), your reverse proxy proves through a DNS record that you own the domain. In your home network, the name only has to lead to your reverse proxy. A certificate authority of your own works too, but you have to install its certificate on every device.

Give FinTrack a name of its own, such as `fintrack.example.org`, not `example.org` itself: FinTrack tells browsers to use only HTTPS for its name **and all names below it**, for a year.

## 1. Get the source

```sh
git clone https://github.com/manni2805/fintrack.git
cd fintrack
git checkout develop
```

Once there are releases, check out the tag of the newest one instead (`git checkout vX.Y.Z`). The branch `main` holds only releases; until the first one there is nothing to run on it.

## 2. Create the secrets

Secrets are files in `./secrets/`, never variables in `.env`. Create them once and [back them up](backup-and-restore.md) – **without `secrets/pepper` no existing password works any more**.

```sh
mkdir -m 700 secrets
openssl rand -base64 36 | tr -d '\n' > secrets/db_password
openssl rand -base64 48 | tr -d '\n' > secrets/pepper
: > secrets/smtp_password          # empty unless your SMTP server needs a password
: > secrets/vapid_private_key     # empty unless you use Web Push
chmod 644 secrets/*
```

The containers run as their own non-root users, so the files must be readable for them (`644`); the directory (`700`) keeps other users of the host out. `secrets/` is ignored by Git.

## 3. Configure

```sh
cp .env.example .env
```

Edit `.env`:

- `APP_URL`: the address users open, e.g. `https://fintrack.example.org` (no path).
- `TRUSTED_PROXIES`: the address your reverse proxy connects from – `10.91.80.1` for a reverse proxy on the same host (see [Reverse proxy](configuration.md#reverse-proxy-and-client-address)).
- Optional: `REGISTRATION_MODE`, `HOUSEHOLD_INVITE_SIGNUP`, `AUTH_LOCAL_MFA` ([two-factor sign-in](two-factor-sign-in.md)), SMTP, [Web Push](web-push.md). Everything else can stay as it is.

## 4. Start

```sh
docker compose up -d --build
docker compose ps --all
```

The first build takes a few minutes. Compose starts PostgreSQL, then the one-shot `migrate` service, which creates or updates the database schema and exits; the API starts only after it succeeded, and `web` only after the API is healthy. `docker compose ps --all` shows `postgres`, `api` and `web` as `healthy` and `migrate` as `Exited (0)`.

If the API does not start, `docker compose logs api` shows the configuration problems (names only, never values); `docker compose logs migrate` shows migration errors.

## 5. Connect the reverse proxy

Point your reverse proxy at `http://127.0.0.1:8080` (or `WEB_BIND_ADDRESS:WEB_PORT`). For Caddy on the same host:

```caddyfile
fintrack.example.org {
	reverse_proxy 127.0.0.1:8080
}
```

The proxy must pass the `Host` header and `X-Forwarded-For`, and must not remove the security headers FinTrack sends (`Content-Security-Policy`, `Strict-Transport-Security`, …). Details: [configuration guide](configuration.md#reverse-proxy-and-client-address).

Check from a machine in your network:

```sh
curl https://fintrack.example.org/api/health
# {"status":"ok"}
```

## 6. Finish the setup

1. Open `APP_URL` in your browser, while FinTrack is still reachable only from your own network. FinTrack shows the setup page.
2. Enter your name, your e-mail address and a password of at least 12 characters. This account is the instance admin.
   FinTrack then asks who can create a user account; you can change that later.
3. Open **Administration** → **Status and configuration** and look whether everything is as you want it: the address of FinTrack, your own address ([reverse proxy](configuration.md#reverse-proxy-and-client-address)) and [mail](configuration.md#mail-smtp).
4. Only now open FinTrack to others, if you want that (DNS, port forwarding, public route of your reverse proxy).

New users need an invitation from you, unless you chose something else. Create it under **Administration** → **Sign-up**: [invite a new user](password-reset-without-mail.md#invite-a-new-user).

## 7. Install FinTrack as an app

An installed FinTrack has its own icon and opens in a window of its own, without the bars of the browser. Everybody does this on their own devices. The browser has to trust the certificate of `APP_URL`; with a certificate warning it only makes a shortcut that opens a tab.

Open `APP_URL` and sign in. FinTrack offers the installation on the overview; later you find it under **Settings → Install app**. By hand:

- **Android (Chrome, Edge):** menu (⋮) → **Add to home screen** or **Install app**.
- **Android (Firefox):** menu (⋮) → **Add app to Home screen**. FinTrack cannot offer this one itself.
- **iPhone and iPad:** Share → **Add to Home Screen** → **Add**. In Safari, Share may be in the menu with the three dots.
- **Computer (Chrome, Edge):** the install icon in the address bar.
- **Mac (Safari):** File → **Add to Dock**. FinTrack cannot offer this one itself.

On an iPhone or iPad, sign in once more in the installed app: it does not share the sign-in with Safari.

If a phone has an icon of FinTrack from an earlier version, remove it and install FinTrack again.

## Next steps

- [Back up FinTrack](backup-and-restore.md) every day, starting today.
- [Configure FinTrack](configuration.md): registration mode, mail, pepper rotation.
- [Make two-factor sign-in mandatory](two-factor-sign-in.md).
- [Update FinTrack](update.md).
