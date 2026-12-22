# B27 · Bank logo

Source: screen catalogue → B27 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

## Purpose

A bank’s logo: see where it comes from, upload your own.

## Content

- Large logo or initials, “Source” (“Own logo” or “Initials”), trademark note, and which files FinTrack takes

## Action

Primary action: “Upload logo” (`filled lg block`).

## Rules

- An own logo (PNG, JPEG or WebP, at most 2 MB and 4096 × 4096 pixels; no SVG, no animation) is drawn anew on the server as a 128 px PNG without metadata, whole and in the middle ([ADR 0029](../../adr/0029-uploaded-images.md)); “Remove own logo”.
- The sheet checks the size before it uploads. Every other reason for a refusal has its own text (`IMAGE_…` in the [API](../api.md#banks-and-their-logos)).
- Only for banks of the catalogue; a bank entered as a name has no logo.
- Admins only.
- Offline: the primary action is disabled, with the offline line (`wifi-off` + “You are offline. You can make changes again once you are online.”) above the buttons; saving failed: `pn-banner tone="danger"` “Not saved” above the buttons, input is kept; session expired: re-login dialog [D02](D02-dialog-sign-in-again.md) (E5).

## Implementation status

- Built in `features/banks/bank-sheet.ts`, opened from [S17](S17-banks-and-logos.md). With an own logo the primary action is “Replace logo”.
- The picker of the device opens from the button and offers PNG, JPEG and WebP. Nothing of the chosen file is shown before the server has checked it; the sheet stays open after the upload and shows the picture of the server.
- “Remove own logo” asks first (`PnDialog.confirm()`, `kind: destructive`), because FinTrack does not keep the file.
- Closed during an upload: the upload is finished, and a toast says how it ended. A switch of the household and the end of the session close the sheet.
- After a lost answer the banks are read again; a new version means that the upload arrived.

## Data

- `PUT /api/households/:hid/bank-logos/:bankKey`
- `DELETE /api/households/:hid/bank-logos/:bankKey`

## Pane components

Pane 0.3.0: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `button[pnButton]` (`filled`, `destructive` for “Remove own logo”), `pn-avatar shape="square" size="lg"` named after the bank for the logo, `pn-list-row` for the source, `PnDialog.confirm()`.

Pane has no file field (candidate): a hidden `<input type="file">` opened by the button.

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Sparkasse
- Button: Close
- Row: Placeholder There is no freely licensed logo for this bank. Upload your own if needed.
- Button: Upload logo (filled)
