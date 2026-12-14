# Install FinTrack with Docker Compose

This guide sets up FinTrack on a Linux host of your home lab with Docker Compose: three containers (`web`, `api`, `postgres`) behind your own reverse proxy, which terminates TLS. Every setting is described in the [configuration guide](configuration.md) and the [configuration reference](../../reference/configuration.md).

> **Finish the setup before anyone else can reach FinTrack.** While no user exists, whoever opens FinTrack first creates the instance admin ([ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md)). Make FinTrack reachable from the internet (DNS, port forwarding, a public reverse proxy route) only after you created the admin account.

## Requirements

- Docker Engine 24 or newer with the Compose plugin (`docker compose version`).
- A reverse proxy with a TLS certificate for the name users will open, e.g. `fintrack.example.org` (Caddy, Traefik, nginx …). FinTrack itself does not terminate TLS and requires `https` in `APP_URL`.
- Git, to fetch the source (the images are built on your host).

FinTrack needs PostgreSQL 15 or newer; the Compose file brings PostgreSQL 18. No service other than `web` publishes a port.

## 1. Get the source

```sh
git clone https://github.com/manni2805/fintrack.git
cd fintrack
git checkout vX.Y.Z   # the release you want to run
```

## 2. Create the secrets

Secrets are files in `./secrets/`, never variables in `.env`. Create them once and keep them with your backups – **without `secrets/pepper` no existing password works any more**.

```sh
mkdir -m 700 secrets
openssl rand -base64 36 | tr -d '\n' > secrets/db_password
openssl rand -base64 48 | tr -d '\n' > secrets/pepper
: > secrets/smtp_password          # empty unless your SMTP server needs a password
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
- Optional: `REGISTRATION_MODE`, `HOUSEHOLD_INVITE_SIGNUP`, `AUTH_LOCAL_MFA` ([two-factor sign-in](two-factor-sign-in.md)), SMTP. Everything else can stay as it is.

## 4. Start

```sh
docker compose up -d --build
docker compose ps
```

The first build takes a few minutes. Compose starts PostgreSQL, then the one-shot `migrate` service, which creates or updates the database schema and exits; the API starts only after it succeeded, and `web` only after the API is healthy. `docker compose ps` shows `postgres`, `api` and `web` as `healthy` and `migrate` as `exited (0)`.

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

Open `APP_URL` in your browser – still only reachable from your own network – and create the instance admin. Only then open FinTrack to others (DNS, port forwarding, public route of your reverse proxy).

The API is ready for the setup (`POST /api/setup`); the setup page of the web app arrives with the sign-in screens. Until then FinTrack shows its start page only.

## Next steps

- [Configure FinTrack](configuration.md): registration mode, mail, pepper rotation.
- Back up `secrets/` together with the database. A backup and restore guide and an update guide follow ([how-to guides](../README.md)).
