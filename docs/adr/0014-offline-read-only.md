# 0014 – Offline is read-only, with a per-user cache

- Status: accepted; where and how the answers are kept is refined by [ADR 0028](0028-offline-cache-in-the-app.md)
- Date: 2026-12-08
- Deciders: the owner (read-only, cache lifetime); details by Claude Code

## Context and problem statement

FinTrack is a PWA used on phones. Reading the last known state without a connection is useful; writing offline would need a write queue, conflict resolution and financial data stored on the device. Devices may be shared in a household. What works offline, and how is cached data protected?

## Considered options

1. No offline support
2. Read-only offline with a cache per user
3. Offline writes with a queue that syncs later

## Decision outcome

Chosen option: "read-only offline with a cache per user".

- (Refined by [ADR 0028](0028-offline-cache-in-the-app.md): the app itself does this, for listed addresses.) The service worker caches successful `GET /api/**` responses (network first) in a cache whose name contains the user id. Pages that were never opened show "Not available offline".
- The cache is cleared on sign-out, on session expiry (any 401), and when a different user signs in; at start the app checks `GET /api/auth/me` against the cached user. Entries older than **30 days** are discarded.
- **No write queue.** Offline every write action is disabled: in sheets the primary action is disabled with the offline line; outside sheets a warning toast explains it. Nothing is saved later.
- **Export is online-only** ([ADR 0004](0004-pdf-export-in-the-backend.md)). Navigations to `/api/**` are excluded from the navigation URLs of the service worker (`ngsw-config.json`), so a download link of an export reaches the API instead of being answered with `index.html`.
- Language and theme changed offline stay on the device; there is no deferred server write ([ADR 0003](0003-theme-and-accent-as-account-setting.md)).
- Client-generated IDs ([ADR 0017](0017-api-conventions.md)) exist for idempotent retries (E5 replay), not for offline writes.
- Switching household is blocked offline, because it clears the cache.

### Consequences

- Good: no sync conflicts; nothing written on the device except cached reads of the current user.
- Bad: cached reads still hold financial data on the device for up to 30 days; mitigated by per-user partitioning and clearing on sign-out and expiry.
- Bad: no recording of a deposit while offline.

## More information

- Runtime: [offline read](../architecture/06-runtime.md#offline-read); screens: [states → Offline](../reference/screens/states.md#offline-fintrack-read-only)
