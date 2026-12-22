# 0028 – The app itself keeps the answers for offline reading, in IndexedDB

- Status: accepted (refines [ADR 0014](0014-offline-read-only.md))
- Date: 2026-12-22
- Deciders: Claude Code (security and architecture details, delegated by the owner); what offline reading offers and its 30 days are decided in ADR 0014

## Context and problem statement

ADR 0014 lets a user read offline what they have already seen, from a cache of their own that is emptied on sign-out, on any `401`, for another user, after a switch of the household and after 30 days. It names the service worker as the place. Angular's service worker cannot do that: a data group has one cache for everybody, a page cannot empty it, and it knows neither who is signed in nor which household is active. Where are the answers kept, which ones, and what guarantees that nobody else ever reads them?

## Considered options

1. **Data groups of Angular's service worker** (`ngsw-config.json`): no code, but one cache for all users, no way to delete it for certain, no time of an answer.
2. **A service worker of our own** that imports `ngsw-worker.js` and handles `/api/**`: can partition by user, but a worker does not know the user; the page would have to tell it, and every message can arrive after the answer it is about. It also puts code of ours in front of the hash check of the app files ([ADR 0021](0021-styles-without-nonce.md)) and cannot be tested with the unit tests.
3. **The app keeps them, in Cache Storage:** has no transactions. “Write this answer if the user is still the same” is two steps, between which another tab can sign out.
4. **The app keeps them, in IndexedDB:** a transaction checks the owner and writes, or does neither, across all tabs.

## Decision outcome

Chosen option 4: a layer at the HTTP client (`core/offline/`), directly on IndexedDB. The service worker keeps handling the files of the app only. No library: the code uses three object stores and one kind of transaction. The unit tests run against `fake-indexeddb`, a development dependency.

### What is kept

- An **allowlist** of the addresses that pages read (`offline-endpoints.ts`). Never: tokens, second factor, sessions, invitations, setup, exports, health, and what only a sheet asks in order to change something. A test compares the OpenAPI document with both lists and fails for a new `GET` nobody has decided on.
- Pictures are not kept: the layer keeps JSON. The list of banks with the versions of their logos is on the allowlist (added on 2026-12-22), the logos are not; offline the app shows the initials.
- `GET /api/auth/me` and `GET /api/config` are kept as the **owner** of the data. They are written only when the server has confirmed the session.
- The key of an answer is its address with sorted parameters. Limits, oldest first out: **10** pages or filters per list, **200** answers, **5 million** characters of JSON together; an answer of more than 1 million is not kept.

Web Push keeps one entry of its own, `fintrack-push` in `localStorage`, without personal data in clear text. It goes with the sign-out, too, but stays after an expired session ([ADR 0031](0031-web-push.md#in-the-web-app)).

### Whose it is, and when it goes

- **Epoch.** A random value in `localStorage`, and a copy with the owner in the database. Data whose epoch is another one does not exist for the app. Emptying replaces the value in `localStorage` first, synchronously, and deletes the database content afterwards. So closing the app in between, or a database that fails, leaves nothing that could be shown; the next start deletes the rest. If the content cannot be deleted, the database is.
- **Before the request, not after the answer.** Signing out and deleting the account empty the cache before they ask the server, and every sign-in empties it before it is known who signed in: the app may be closed before the answer.
- **Lease.** An answer is kept only with the right (user, epoch, version) with which its request was sent, and the transaction that writes it checks all three. The version changes with the household and the user's rights, so an answer from before either is neither kept nor shown. Late answers are dropped by the interceptor of [ADR 0005](0005-re-login-during-input.md) as before.
- **Two tabs.** Emptying in one ends the right of all. Only a sign-in or a start of the app takes the store from nobody; a tab that was open all the time cannot, even if its session check still succeeds (after a sign-out without a connection the cookie lives on).
- Any `401` empties everything; `403` and `404` remove the answers of that address and below it, as does deleting the record. Other rights or another household found at the start empty the answers.
- 30 days count from each answer, and for the whole store from the last time the server confirmed the user.

### When it is read

- **Network first.** An answer of FinTrack is never replaced, also not `401`, `403`, `404` or `500`. The store is read only without an answer: no connection, `502`, `503` or `504` without an error code of the API (a proxy in front of a FinTrack that is not running; Angular's service worker says `504` offline), or silence for 8 seconds where there is something to show.
- From then on FinTrack counts as unreachable (`Connectivity.online()` is false), whether or not there is a network, and writing is disabled. Failed writes do not switch this state: they keep their message and “Retry”. Neither do reads before the sign-in, where there is nothing to show, and reads that carry `NO_COPY`.
- **Coming back.** The app asks `GET /api/auth/me` when the network returns, the app comes to the foreground or a page opens, and otherwise after 2, 5, 10, 20 and then every 30 seconds while it is visible. Until the answer no other request is sent, unless its page has a kept answer. The same user: the pages read again. Another user: everything is emptied and the start page opens for them. `401`: everything is emptied and the sign-in opens; if the session began in this tab, D02 opens instead, which keeps the input of an open form (E5).
- Decisions are never based on a kept answer: such reads carry `NO_COPY` or are not on the allowlist.

### A session ended on the server while the device is offline

Whoever holds a phone whose session was ended elsewhere – a lost phone, a changed password, a removed member – can go on reading what was last seen on it, as long as it stays offline and at most 30 days after the server last confirmed the session. No server can prevent that; ADR 0014 accepts it. What limits it:

- it is only what this user had opened on this device, within the limits above, and nothing that gives access: no token, no recovery code, no invitation;
- nothing can be changed, and the first contact with FinTrack empties everything before anything else is read;
- the time of the data is always shown, so old data is not mistaken for the current state;
- against somebody who has the unlocked phone, the lock and encryption of the device are the protection. Encrypting the store would not help: the app would have to keep the key next to it. The content is not protected against other programs of the same operating system user either, as with every website.

The 30 days are enforced by the app. If it is never opened again, the data stays until the browser or the user deletes the site data.

### Why this does not contradict `Cache-Control`

The API forbids shared and unvalidated caching (`no-cache`, `no-store`) because an HTTP cache knows no user and no sign-out. That stays. This copy is made by the app on purpose, only of listed addresses, with an owner, a lifetime and a way to delete it. A proxy must still cache nothing below `/api/`.

### Consequences

- Good: a clear rule for who may read, enforced in one transaction; testable without a browser; no new runtime dependency.
- Good: “connected, but the server is down” reads like offline, which is common with a FinTrack at home.
- Bad: financial data and names lie unencrypted in the browser's profile, as ADR 0014 accepts.
- Bad: another household, also a switch and back, starts with an empty cache.
- Bad: after a sign-out or an account deletion that the server refuses, nothing is kept until the next start or sign-in.
- Neutral: without IndexedDB or `localStorage` the app works as before, without offline reading.

## More information

- Runtime: [offline read](../architecture/06-runtime.md#offline-read); screens: [states → Offline](../reference/screens/states.md#offline-fintrack-read-only)
