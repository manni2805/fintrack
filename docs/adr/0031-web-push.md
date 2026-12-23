# 0031 – Web Push

- Status: accepted
- Date: 2026-12-22
- Deciders: the owner (Web Push is optional, every person turns it on for each device, the three lock screen levels with “Without amounts” as the default, delivery through the push services of Google, Mozilla, Apple and Microsoft, 2026-12-22); security and architecture by Claude Code (delegated by the owner on 2026-12-07)

## Context and problem statement

FinTrack tells its users things in the app ([ADR 0026](0026-notifications-in-the-app.md)). Somebody who does not open it learns nothing. Web Push brings a notification to the lock screen, but only through the push service of the browser. So for the first time FinTrack sends requests to companies outside, and it sends them to an address that came from a browser. A lock screen can also be read by others.

How are messages sent, who gets them, what leaves the server, and what happens when it fails?

The API came first; [in the web app](#in-the-web-app) was added on 2026-12-23.

## Considered options

For the encryption (RFC 8291) and the signature (RFC 8292):

1. The library `web-push` for everything
2. `web-push` for the message, own code for the request
3. Own code for both, with `node:crypto`

For the moment of sending:

1. In the transaction of what is told
2. After the commit, in the memory of the API process
3. A queue in the database

For what a subscription belongs to:

1. The user
2. The session of the device

## Decision outcome

Chosen: option 2 in each case.

### Library

- `web-push` 4.0.0 encrypts and signs. It is licensed under MPL-2.0. That licence names the AGPL as a “Secondary License”, and the package has no notice that excludes it, so the two are compatible. Its 16 further packages have MIT, ISC, BSD or Apache licences, and `npm audit` had no finding. It is maintained, but slowly: the version before came almost three years earlier.
- Own code for the encryption would be short. A mistake in it would not be noticed, though, and the library does it right. A test decrypts its messages with code written from the RFCs, which is itself checked with the example of RFC 8291.
- The API sends the request itself. The library has no limit for the whole attempt, reads an answer of any size into memory and puts the address of the device into its error, from where it could reach the log.

### Configuration

- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` are set together or not at all. Without them nothing is sent, no device can register, and `pushEnabled` in `GET /api/config` is false.
- The API checks at the start that the two keys belong together. A message about a wrong value names the variable, never the value.
- `vapid-keys` in the CLI makes a pair. It needs no configuration and no database.
- New keys make every subscription useless, because a browser accepts messages only from the key it subscribed with. There is no rotation.

### Which addresses

A user could give the API any address and so make it send requests into its own network (SSRF). Only `https` without a port, credentials or a fragment passes, at one of these hosts:

| Company   | Host                                        |
| --------- | ------------------------------------------- |
| Google    | `fcm.googleapis.com`                        |
| Mozilla   | `updates.push.services.mozilla.com`         |
| Apple     | a name that ends with `.push.apple.com`     |
| Microsoft | a name that ends with `.notify.windows.com` |

The address must be written exactly as a URL parser writes it. It is checked when it is registered and again before each request, and no redirect is followed. A browser with another push service cannot use Web Push with FinTrack.

### A subscription belongs to a session

- `push_subscription.session_id` refers to the session with `ON DELETE CASCADE`. Signing out, ending other sessions, a password reset, deactivating and deleting the user all delete sessions, so they also end the messages. No code has to remember it.
- Before sending, the API checks what a request would be checked for as well: the session has not expired, the account is active, and there is a second factor if one is required.
- A new password or a new second factor replaces the session of the device. The subscription moves to the new session.
- **Consequence:** a session ends after 14 days without use and after 30 days at the latest ([ADR 0012](0012-passwords-and-sessions.md)). From then on the device gets nothing until its user signs in again, and the app has to register it again after each sign-in. A device that shows data for longer than it may read it would undermine the session limits.
- A session has one subscription and an endpoint exists once. A browser has one endpoint for everybody who signs in on it, so it moves to the user who registers it. Whoever knows the endpoint of somebody else could take it away from them, but it is a long random address that only the browser and FinTrack know, and FinTrack never shows it.
- A user has at most ten devices. One more drops the oldest.

### Who gets what

- The transaction that makes a notification remembers its id. After the commit the API reads it again and applies the rules of the list in the app: the membership, the rights now, and the switch of the kind. `admin` cannot be switched off. What was read in the meantime is not sent.
- If the process stops between the commit and the sending, the push is lost. The notification is in the app. That is why there is no queue in the database.
- **One request or one daily run sends at most three messages to a device.** If there are more, one message says how many. The daily run is one batch, although it has a transaction for each savings rate and household. Otherwise somebody with twenty savings rates would get twenty messages at six in the morning.
- There is no limit across requests. A member of a household who changes rights again and again can cause a message each time. The others can switch the household activity off.

### Lock screen

- “Full” has names and amounts, “Without amounts” has names only, “Only ‘New notification’” has neither. The default is “Without amounts”.
- The API writes the text, in the language of the user, from `packages/shared`. A test checks every kind in both languages for amounts and names.
- The summary of several notifications says only how many there are.

### What the push service learns

- It learns that this FinTrack sent something to this device, when, and the public key and the contact address of `VAPID_SUBJECT`. It sees the network address of the server.
- It cannot read the text. The message is encrypted for the browser, and only the browser has the key.
- The length says nothing either: every message is filled up to a multiple of 1024 bytes.
- The message has the text, the id of the notification and the path to open. The app decides after the tap what the user may see.

### Sending and failures

- Sending starts after the response. Two batches run at once, each for up to four users. This queue is separate from the one of the mails.
- An attempt has four seconds. `429` and `5xx` get one more attempt after a second, unless the service asks for a longer pause. Everything else is given up. A push service keeps a message for a day (TTL).
- `404` and `410` mean that the device is gone; its subscription is deleted.
- The log has one line for each batch with counts and error classes such as `HTTP_403`. It never has an address, a key, a user or a text ([ADR 0019](0019-structured-logging-without-personal-data.md)).
- The test notification goes to the own devices only, five times in 15 minutes. The request waits, so the app can say how many devices were reached. It is not listed in the app.

### In the web app

- **The browser asks only after a tap** on “Notifications on this device” (S19). Every device has its own switch; what the lock screen shows is one setting for all of them.
- **The switch shows what the browser has.** The app cannot ask the API whether it knows a device, and it need not: a push service takes nothing for a subscription that the browser has ended. So turning off ends it in the browser first and then tells the server. After a lost answer while turning on, the app ends the new subscription again. Either way “off” is true, whatever the server still knows.
- **Registering again.** The app registers the subscription at every start and after every sign-in, also in D02, because it ended with the session. If that fails, the switch stays on and S19 says that notifications may not arrive, with “Try again”. With another public key, or if the browser has lost its subscription, the app subscribes anew.
- **Nothing waits for it.** The start, the sign-in and the sign-out go on while the browser or its push service is silent.
- **What stays on the device:** one entry in `localStorage`, `fintrack-push`: a random salt and the SHA-256 of the salt and the user id. The app needs it to know after a sign-in whether this is the person who turned notifications on. It names nobody; only somebody who already has the id of a user could check whether it is theirs.
- **Shared browser.** Signing out and deleting the account remove the entry at once and end the subscription. After an expired session both stay, so that the same person gets messages again after the sign-in. If somebody else signs in, the app ends the subscription and removes the entry; nothing is registered for them, and the first person has to turn it on again.
- If the browser takes the permission away, the app forgets the entry as well. A permission that comes back does not turn notifications on by itself.
- **The service worker is still the one of Angular**, unchanged ([ADR 0028](0028-offline-cache-in-the-app.md)). It shows the message. An open app that shows the bell reads the notifications again for every message, whatever it says.
- **A tap does not load an open app again.** The payload asks Angular's service worker only to bring an open window to the front (`focusLastFocusedOrOpen`), or to open the path if there is none. The open app then goes there with its router. It stays where it is while a sheet or a dialog is open or the page has input that is not saved; the bell shows the news.
- After a tap the normal guards decide. If nobody is signed in, the sign-in leads to `/notifications` or `/settings/notifications` afterwards. Only these two addresses are remembered, in memory.

### Consequences

- Good: without keys nothing changes, and no request leaves the server.
- Good: whoever loses the right to see something also stops getting it on the lock screen.
- Bad: FinTrack depends on four companies for this feature, and on hosts that they may change.
- Bad: a device that is rarely used stops getting messages.
- Bad: on an iPhone Web Push works only when FinTrack is installed on the Home Screen. That is a rule of iOS.

## Links

- [ADR 0026](0026-notifications-in-the-app.md): which notifications there are
- [Set up Web Push](../how-to/self-hosting/web-push.md)
- [RFC 8030](https://www.rfc-editor.org/rfc/rfc8030), [RFC 8291](https://www.rfc-editor.org/rfc/rfc8291), [RFC 8292](https://www.rfc-editor.org/rfc/rfc8292)
