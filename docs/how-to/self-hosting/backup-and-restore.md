# Back up and restore FinTrack

This guide makes an encrypted backup of a running FinTrack, repeats it every day, and brings it back on another host. It is written for a Linux host and the installation of the [install guide](install.md), with the source in `~/fintrack`.

## What belongs in a backup

| Part                                             | What it is for                                                                                              | Without it                                                                                                                                                                                           |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The database dump                                | all data: users, households, goals, bookings, settings of the instance                                      | everything is lost                                                                                                                                                                                   |
| `secrets/pepper`, and `PEPPER_ID` in `.env`      | checks every password, decrypts the secrets of the authenticator apps                                       | **no password and no authenticator app works.** Every user needs a [reset link](password-reset-without-mail.md), and with two-factor sign-in a recovery code or [`mfa-reset`](two-factor-sign-in.md) |
| `compose.override.yaml`, if you have one         | your changes, for example the previous pepper [during a rotation](configuration.md#pepper-and-its-rotation) | your changes are gone; during a rotation, users who are not moved to the new pepper cannot sign in                                                                                                   |
| the rest of `.env`, `secrets/smtp_password`      | your settings and the password of your mail server                                                          | you set them again                                                                                                                                                                                   |
| `secrets/vapid_private_key`, if you use Web Push | signs the messages to the devices                                                                           | you make [new keys](web-push.md), and every person turns notifications on again                                                                                                                      |
| `secrets/db_password`                            | the API signs in to PostgreSQL with it                                                                      | you create a new one: the dump does not contain it, and a new database takes the new one                                                                                                             |
| the commit or tag that was running               | the dump fits this version and newer ones                                                                   | you have to guess; an older version cannot use the dump                                                                                                                                              |

**A backup is as sensitive as FinTrack itself.** It holds the financial data of all users. Encrypt it, and keep a copy on another machine: a backup on the same disk does not survive the disk.

The guide writes two files, one with the dump and one with the configuration. If you can, keep them in different places: then nobody who finds a dump also has the pepper.

## 1. Create a key for the backups

The guide encrypts with [age](https://github.com/FiloSottile/age) (`sudo apt install age` on Debian and Ubuntu). The host needs only the public key, so it can write backups but not read them.

On **your own computer**, not on the host:

```sh
age-keygen -o fintrack-backup.key
```

The command prints the public key (`age1…`). Keep the file `fintrack-backup.key` in your password manager. **Without it, no backup can be read.**

## 2. Create the backup script

On the host, create the directory `~/bin` (`mkdir -p ~/bin`), save this as `~/bin/fintrack-backup` and put your public key into `recipient`:

```sh
#!/bin/sh
# Writes an encrypted backup of FinTrack and deletes the oldest ones.
app="$HOME/fintrack"             # the directory of compose.yaml
target="$HOME/fintrack-backups"
recipient="age1…"                # your public key
keep=14                          # how many backups stay

set -eu
umask 077
mkdir -p "$target"
work=$(mktemp -d "$target/.work.XXXXXX")
trap 'rm -rf "$work"' EXIT
name="fintrack-$(date -u +%Y%m%dT%H%M%SZ)"
cd "$app"

# The database, as one consistent state; FinTrack keeps running. Then check that it is readable.
docker compose exec -T postgres pg_dump --username fintrack --format custom fintrack > "$work/dump"
docker compose exec -T postgres pg_restore --list < "$work/dump" > /dev/null

# The configuration and the commit that is checked out.
git rev-parse HEAD > "$work/backup-commit"
set -- .env secrets
if [ -f compose.override.yaml ]; then set -- "$@" compose.override.yaml; fi
tar -cf "$work/config" -C "$work" backup-commit -C "$app" "$@"

age --encrypt --recipient "$recipient" --output "$work/dump.age" "$work/dump"
age --encrypt --recipient "$recipient" --output "$work/config.age" "$work/config"
mv "$work/config.age" "$target/$name.config.tar.age"
mv "$work/dump.age" "$target/$name.dump.age"

# Only after a complete new backup: delete all but the newest.
ls -1 "$target"/fintrack-*.dump.age | sort -r | tail -n "+$((keep + 1))" | while read -r old; do
  rm -f -- "$old" "${old%.dump.age}.config.tar.age"
done
echo "Backup written: $target/$name"
```

Make it executable and run it once, as the user who runs `docker compose` for FinTrack:

```sh
chmod 700 ~/bin/fintrack-backup
~/bin/fintrack-backup
ls -l ~/fintrack-backups
```

You see two files, `….config.tar.age` and `….dump.age`. If a step fails, the script stops, writes no backup and deletes no old one.

## 3. Run it every day

Open the cron table of the same user with `crontab -e` and add one line:

```cron
15 3 * * * $HOME/bin/fintrack-backup >> $HOME/fintrack-backups/backup.log 2>&1
```

The backup now runs every night at 03:15 and keeps the newest 14. Then:

- Copy `~/fintrack-backups` to another machine, with the tool you already use for your other backups.
- Look at `backup.log` and the date of the newest file from time to time. Nobody tells you when a backup fails.
- Run the script by hand before every [update](update.md) and after every change of `.env` or `secrets/`.

## Restore on another host

You need the two files of one backup, the key `fintrack-backup.key`, and a host that meets the [requirements](install.md#requirements) and has age. If the old instance still runs, stop it first (`docker compose stop`): what users enter there after the backup is not in the new one.

1. Get the source. Unpack the configuration into it, then check out the commit of the backup. `TIME` is the time in the file names of the backup:

   ```sh
   git clone https://github.com/manni2805/fintrack.git ~/fintrack
   cd ~/fintrack
   age --decrypt --identity ~/fintrack-backup.key ~/fintrack-TIME.config.tar.age | tar -xpf -
   git checkout "$(cat backup-commit)"
   rm backup-commit
   ```

2. Start **only** PostgreSQL. The database must be empty, so the other containers have to wait:

   ```sh
   docker compose up -d --wait postgres
   ```

3. Restore the dump. The command prints nothing when it works. If it fails, it changes nothing:

   ```sh
   age --decrypt --identity ~/fintrack-backup.key ~/fintrack-TIME.dump.age |
     docker compose exec -T postgres pg_restore --username fintrack --dbname fintrack --single-transaction
   ```

4. Start the rest:

   ```sh
   docker compose up -d --build
   docker compose logs migrate
   ```

   The log ends with `No pending migrations`: dump and source fit together. If it says that the database is newer than this version of FinTrack, the source is older than the dump: check out the version that made the dump, or a newer one.

5. Point your reverse proxy at the new host ([install guide](install.md#5-connect-the-reverse-proxy)). If the address of FinTrack or of the proxy is a new one, change `APP_URL` or `TRUSTED_PROXIES` in `.env` and run `docker compose up -d`.
6. Sign in with your old password and look at your data.
7. Delete `fintrack-backup.key` from the host.

Everything is as it was at the time of the backup. Savings rates that were due since then are booked when the API starts. A user account that was deleted after the backup is back: delete it again.

If step 4 says that the port or the network is in use, another FinTrack or another service uses it. If step 3 says that something `already exists`, the database was not empty.

## Check a backup beside the running FinTrack

A backup is only good if it can be restored. Try it now and then, on any host with Docker – the one that runs FinTrack is fine. The copy gets its own directory, project name, images, port and network, so it does not touch the running FinTrack.

1. Do step 1 of the restore, but with the directory `~/fintrack-check`:

   ```sh
   git clone https://github.com/manni2805/fintrack.git ~/fintrack-check
   cd ~/fintrack-check
   age --decrypt --identity ~/fintrack-backup.key ~/fintrack-backups/fintrack-TIME.config.tar.age | tar -xpf -
   git checkout "$(cat backup-commit)"
   ```

2. Change these lines in `~/fintrack-check/.env`, and add the first one:

   ```dotenv
   COMPOSE_PROJECT_NAME=fintrack-check
   APP_URL=https://fintrack-check.example.org
   WEB_PORT=8081
   TRUSTED_PROXIES=10.91.81.1
   ```

   If you use mail, remove every `SMTP_*` line and empty `secrets/smtp_password` of the copy, so that it sends none. With a password but without `SMTP_HOST` its API does not start. If you use Web Push, remove every `VAPID_*` line and empty `secrets/vapid_private_key` of the copy: it knows the devices of your users and would send them notifications.

3. Create `~/fintrack-check/compose.override.yaml` (if the backup brought one, add this to it):

   ```yaml
   services:
     migrate:
       image: fintrack-check-api:local
     api:
       image: fintrack-check-api:local
     web:
       image: fintrack-check-web:local
   networks:
     frontend:
       ipam:
         config:
           - subnet: 10.91.81.0/24
             gateway: 10.91.81.1
   ```

4. Make sure that the copy has its own name. This must print `name: fintrack-check`:

   ```sh
   docker compose config | head -n 1
   ```

5. Do steps 2 to 4 of the restore in `~/fintrack-check`, with the dump from `~/fintrack-backups`.
6. Compare some numbers with the running FinTrack. Run this in both directories:

   ```sh
   docker compose exec postgres psql --username fintrack --command \
     'SELECT (SELECT count(*) FROM app_user) AS users, (SELECT count(*) FROM goal) AS goals, (SELECT count(*) FROM booking) AS bookings'
   ```

7. Only a sign-in shows that the pepper is right. Give your reverse proxy a second route, from `fintrack-check.example.org` to `127.0.0.1:8081`, open it from your own network and sign in.
8. Remove the copy, its database and its images. Check with `pwd` that you are in `~/fintrack-check`: **in the wrong directory, the first command deletes your real data.**

   ```sh
   docker compose down --volumes
   docker image rm fintrack-check-api:local fintrack-check-web:local
   cd ~ && rm -rf ~/fintrack-check
   ```

   Remove the route, and delete the key from the host.

## Related

- [Update FinTrack](update.md), and how to go back with a backup
- [Pepper and its rotation](configuration.md#pepper-and-its-rotation)
