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

## Data

- –

## Pane components

Pane 0.1.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`).

## Elements in the prototype (English UI)

- Heading: Install FinTrack
- Button: Close
- Button: Install app (filled)
- Button: Later (plain)
