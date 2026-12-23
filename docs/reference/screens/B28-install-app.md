# B28 · Install app

Source: screen catalogue → B28 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

Install the app (PWA).

## Content

- Text per platform (home screen / desktop), benefits as a list

## Action

Primary action: “Install app” (`filled lg block`).

- “Later” (`plain`, `lg block`).

## Rules

- Appears once after the first sign-in; “Later” hides it for 14 days.
- iOS: instructions Share → “Add to Home Screen”, as there is no install dialog.
- Usable offline (installing needs no server).

## Implementation status

Built in `features/install/` (`InstallOffer`, `InstallSheet`) and `core/install/` (`InstallPrompt`, `Install`):

- **Who gets it:** browsers that send `beforeinstallprompt` (Chrome, Edge and other Chromium browsers on Android and the desktop) with their own dialog, and iPhone and iPad with three steps. Nobody else, and nobody in the installed app (`display-mode: standalone`, on iOS `navigator.standalone`). Safari on a Mac and Firefox on Android can install FinTrack from their menus, but do not tell a page so; the [installation guide](../../how-to/self-hosting/install.md) names the way.
- **When:** on the overview (S01), a moment after it has opened. Never on top of a sheet, a dialog or D02, and not on the pages before the sign-in (setup, invitation): then with the next visit of the overview.
- **Later:** `localStorage` key `fintrack-install-offer` holds the time from which it may come again, or `never` after the installation or “Got it”. It is stored when the sheet opens, so X, a swipe and closing the app count as “Later”. For this device only, not personal data; it stays after signing out. If the device cannot store it, FinTrack does not ask.
- **Text:** “home screen” on a phone or tablet, “computer” otherwise. On iOS the steps come before the benefits, and the primary action is “Got it”: Share → “Add to Home Screen” → “Add”.
- **From S19:** on an iPhone or iPad “Notifications on this device” leads here with “Show how”, because iOS allows Web Push only in the installed app ([S19](S19-notification-settings.md)).
- The browser allows one use of its dialog. After a no, “Install app” in S16 is gone until the browser offers it again, usually with the next start.

## Data

- –

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`).

## Elements in the prototype (English UI)

- Heading: Install FinTrack
- Button: Close
- Button: Install app (filled)
- Button: Later (plain)
