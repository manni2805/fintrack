# D01 · Dialog: sign out

Source: screen catalogue → D01 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

`PnDialog.confirm()` (alertdialog), safe action first (`kind: 'destructive'` for “Sign out”).

## Purpose

Confirmation before signing out.

## Text

Title “Sign out?”, text “Your data stays saved. You can sign in again at any time.” Offline: “You are offline. The saved state will be deleted from this device, and you can only sign in again with a connection.” (Z04)

## Actions

Cancel / Sign out

## Data

`POST /api/auth/logout` (the response carries `Clear-Site-Data: "cache"`); the offline cache of this user is cleared before the request ([ADR 0014](../../adr/0014-offline-read-only.md), [ADR 0028](../../adr/0028-offline-cache-in-the-app.md)); keep only the language and appearance cache; toast “You are signed out” (`PnToast.show()`).

## Implementation status (first slice, auth UI)

- Built with `PnDialog.confirm()` (`kind: destructive`) in S15. After `POST /api/auth/logout` the session state is cleared (CSRF token, user, `OfflineCache.clear()`), the device language and appearance stay, a toast says "You are signed out" and A01 opens. Without an answer from FinTrack the session ends on this device only.
