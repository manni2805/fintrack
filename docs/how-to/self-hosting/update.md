# Update FinTrack

This guide brings a FinTrack that you [installed with Docker Compose](install.md) to a newer version, shows how to check the result, and how to go back. FinTrack is not reachable for a short time while the containers restart.

Until the first release 0.1.0, updates come from the branch `develop`. It changes often and can break, and there is no promise that an update works. **Make a backup before every update.**

Run all commands in the directory of your `compose.yaml`.

## 1. Read what changes

```sh
git fetch --tags origin
git log --oneline HEAD..origin/develop
git diff HEAD origin/develop -- CHANGELOG.md .env.example compose.yaml
```

In the changelog, read the new entries under **Notes for self-hosters**: database migrations, new environment variables, breaking changes and manual steps. For a release, put its tag (`vX.Y.Z`) in the place of `origin/develop`.

## 2. Back up

Write down the version that runs now, and make a backup with the script of the [backup guide](backup-and-restore.md):

```sh
git rev-parse HEAD
~/bin/fintrack-backup
```

Do not skip this. An update can change the database so that the old version cannot use it any more; then the backup is the only way back.

## 3. Get the new version and build it

```sh
git checkout develop
git pull --ff-only
docker compose build
```

For a release, run `git checkout vX.Y.Z` instead of the first two commands. FinTrack keeps running while the images build. If the build fails, nothing has changed for your users.

If the notes ask for it, change `.env` or create a file in `secrets/` now. Docker Compose does not start FinTrack while a secret file is missing.

## 4. Start it

```sh
docker compose up -d
```

Compose stops the old API and then runs the service `migrate`. It applies the database migrations that are new since your version, each one completely or not at all, and exits. The new API starts only after `migrate` succeeded, and `web` after the API is healthy. From here on, until the API is healthy, FinTrack does not answer.

## 5. Check that it worked

```sh
docker compose ps --all
docker compose logs --tail 20 migrate
curl https://fintrack.example.org/api/health
```

- `postgres`, `api` and `web` are `healthy`, and `migrate` is `Exited (0)`.
- The log of `migrate` names every migration it applied (`Applied migration …`), or says `No pending migrations`.
- The last command answers `{"status":"ok"}`.

Then sign in and look at your data.

If `migrate` failed, its log says why. The new API does not start and the old one is stopped, so FinTrack stays off. [Go back](#go-back-to-the-version-before) and [report the problem](../../../SUPPORT.md), without personal data.

## 6. Open apps on phones and computers

You do not have to do anything on the devices. The browser keeps the app on the device, so an update arrives in two steps:

1. The next time somebody opens FinTrack, the old app still starts and loads the new one in the background. An app that stays open looks for a new version when it comes back to the foreground, at most once per hour.
2. Then FinTrack says **A new version is ready**. **Reload** starts it at once; otherwise it starts the next time FinTrack is opened. FinTrack never reloads by itself, so nobody loses what they are typing.

FinTrack shows the message only after signing in. A version of FinTrack from before this message (before 22 December 2026) shows none. If something does not work right after an update, close FinTrack completely – all tabs, and on a phone also in the list of open apps – and open it again, twice if necessary. Users stay signed in.

The icon and the name of an installed app change on their own some time after an update that changes them; on an iPhone or iPad only when the app is installed again.

## 7. Remove old images

When the new version works, delete the images of the version before and the files that Docker kept from the builds:

```sh
docker image prune --filter label=com.docker.compose.project=fintrack
docker builder prune
docker system df
```

The filter limits the first command to images that Compose built for FinTrack; images in use stay. Newer Docker installations delete replaced images themselves, then there is nothing to remove. The second command empties the build cache of **all** projects on this host; the only effect is that the next build takes longer. The last one shows how much space Docker uses.

## Go back to the version before

**If `migrate` said `No pending migrations`,** the database did not change. Check out the version you wrote down in step 2, in the place of `COMMIT`, and start it:

```sh
git checkout COMMIT
docker compose up -d --build
```

**If a migration was applied,** the old version does not fit the database any more. Restore the backup from before the update as well. **Everything that users entered since that backup is lost.**

If you start the old version without the backup, it refuses to work: `migrate` exits with code 1 and writes nothing, and Compose does not start the API. `docker compose logs --tail 20 migrate` then shows `The database is newer than this version of FinTrack` and the names of the migrations that the old version does not know. The API and its admin commands (`dist/cli.js`) check the same. You can still choose: check out the newer version again and start it, or go on with the steps below. There is no switch to skip the check.

Versions from before this check was added (see "Database newer than FinTrack" in the [changelog](../../../CHANGELOG.md)) do not notice a newer database: they start, and can fail or write wrong data. With them, never leave out the backup.

1. Stop FinTrack, but not the database, and check out the old version:

   ```sh
   docker compose stop web api
   git checkout COMMIT
   ```

2. Put the new database aside and create an empty one:

   ```sh
   docker compose exec postgres psql --username fintrack --dbname postgres \
     --command 'ALTER DATABASE fintrack RENAME TO fintrack_after_update' \
     --command 'CREATE DATABASE fintrack'
   ```

3. Restore the dump; `TIME` is the time in its file name. For this you need the key of your backups on the host, until you are done:

   ```sh
   age --decrypt --identity ~/fintrack-backup.key ~/fintrack-backups/fintrack-TIME.dump.age |
     docker compose exec -T postgres pg_restore --username fintrack --dbname fintrack --single-transaction
   ```

4. If you changed `.env` for the update, undo that. Start the old version and check it as in step 5 above:

   ```sh
   docker compose up -d --build
   ```

5. When everything works, delete the database you put aside:

   ```sh
   docker compose exec postgres dropdb --username fintrack fintrack_after_update
   ```

Do not use `migrate.js revert` to go back: in the new version it deletes the data in the tables that the update added, and the old version refuses it.

## A new major version of PostgreSQL

`compose.yaml` pins the version of PostgreSQL. Small updates (18.7 to 18.8) need nothing from you. A new **major** version (18 to 19) cannot read the files of the old one: the data has to go through a dump and a restore. The notes for self-hosters will say so and list the steps. Never change the major version of the `postgres` image yourself without a dump.

## Related

- [Back up and restore FinTrack](backup-and-restore.md)
- [Configuration reference](../../reference/configuration.md)
- [Changelog](../../../CHANGELOG.md)
