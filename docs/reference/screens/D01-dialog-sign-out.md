# D01 · Dialog: sign out

Source: screen catalogue → D01 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

`PnDialog.confirm()` (alertdialog), safe action first (`kind: 'destructive'` for “Sign out”).

## Purpose

Confirmation before signing out.

## Text

Title “Sign out?”, text “Your data stays saved. Next time you sign in with your password.” Offline: “You are offline. The saved state will be deleted from this device, and you can only sign in again with a connection.” (Z04)

## Actions

Cancel / Sign out

## Data

`POST /api/auth/logout` (the response carries `Clear-Site-Data: "cache"`); then clear the offline cache of this user ([ADR 0014](../../adr/0014-offline-read-only.md)); keep only the language and appearance cache; toast “You are signed out” (`PnToast.show()`).

## Implementation status (first slice, auth UI)

- Built with `PnDialog.confirm()` (`kind: destructive`) in S15. After `POST /api/auth/logout` the session state is cleared (CSRF token, user, offline cache hook `OfflineCache.clear()`), the device language and appearance stay, a toast says "You are signed out" and A01 opens. Offline the session ends on this device only.
