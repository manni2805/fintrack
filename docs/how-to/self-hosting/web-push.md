# Set up Web Push

With Web Push, FinTrack shows notifications on the lock screen even when the app is closed. It is optional. Without the keys of this guide nothing changes and FinTrack sends nothing to a push service.

With the keys, **Settings** → **Notifications** has more to offer: each person turns notifications on for each of their devices, chooses what the lock screen shows, and can send a test.

## What you need

- FinTrack at an `https` address. Browsers allow Web Push only there.
- The `api` container must reach the internet on port 443.
- On an iPhone or iPad, people must first add FinTrack to the Home Screen and open it from there. Safari alone cannot do it.

## What leaves your server

FinTrack sends each message to the push service of the browser: Google (Chrome, most Android browsers), Mozilla (Firefox), Apple (Safari, every browser on an iPhone) or Microsoft (Edge). FinTrack sends nothing to other hosts.

The push service learns:

- that your server sent something to this device, and when,
- the address of your server in the internet,
- the public key and the contact address you set below.

It cannot read the text. Each message is encrypted for the browser, and all short messages have the same length. How much the lock screen shows is a setting of each person; amounts are left out by default. The reasons are in [ADR 0031](../../adr/0031-web-push.md).

## 1. Make the keys

```sh
docker compose run --rm --no-deps api node dist/cli.js vapid-keys
```

The command prints two lines, `VAPID_PUBLIC_KEY=…` and `VAPID_PRIVATE_KEY=…`. It stores nothing.

## 2. Enter them

1. Put the value of `VAPID_PRIVATE_KEY`, without the name, into `secrets/vapid_private_key`. It is a secret like a password.
2. Add the public key and an address where a push service can reach you to `.env`:

   ```sh
   VAPID_PUBLIC_KEY=B…
   VAPID_SUBJECT=mailto:admin@example.org
   ```

   `VAPID_SUBJECT` can also be an `https:` address.

3. Start the API again: `docker compose up -d`.

If one of the three is missing or the keys do not belong together, the API does not start. The log names the variable (`docker compose logs api`).

## 3. Check it

1. `https://your-address/api/config` now has `"pushEnabled":true`. An open app learns it with its next start.
2. In FinTrack, open **Settings** → **Notifications** and turn on **Notifications on this device**. The browser asks for the permission.
3. Choose **Send test notification**. It arrives within a few seconds. A tap opens the settings again.

When messages do not arrive, look for `Web Push` in the log of the API. The line has counts and error classes:

| Error class                            | Meaning                                                                |
| -------------------------------------- | ---------------------------------------------------------------------- |
| `HTTP_401`, `HTTP_403`                 | the push service refuses the keys, for example after they were changed |
| `HTTP_429`, `HTTP_5…`                  | the push service is busy; the message is lost                          |
| `ENOTFOUND`, `ECONNREFUSED`, `TIMEOUT` | the container does not reach the internet                              |

If FinTrack says that the browser is not supported, its push service is none of the four above. FinTrack sends nothing to others.

## What to tell your users

- Every device has its own switch. After signing out it is off again.
- A session ends after 14 days without opening FinTrack, and after 30 days at the latest. Then there are no notifications until the next sign-in. After it they come again by themselves.
- On a shared browser only the person who turned them on gets notifications. If somebody else signs in, they go off, and the first person has to turn them on again.

## Keep the keys

Do not change the keys. A browser accepts messages only from the keys it knows, so with new ones a device gets nothing until its user opens FinTrack there again. Keep `secrets/vapid_private_key` in your [backup](backup-and-restore.md).

To turn Web Push off, empty `secrets/vapid_private_key`, remove both `VAPID_*` lines from `.env` and start the API again.
