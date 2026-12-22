# B29 · Set up two-factor sign-in

New sheet (2026-12-14), not in the prototype (whose B29 “Prototype switches” is not part of FinTrack). Decision: [ADR 0024](../../adr/0024-mfa-for-local-sign-in.md).

Sheet (Pane `pn-sheet`, declarative: the last step has to ask before it closes, which `PnSheet.open()` cannot). Only the primary action sits in `.pn-sheet-actions`, the bottom edge that stays visible: more buttons there would take half of a small phone and cover the field.

## Purpose

Turn on two-factor sign-in: connect an authenticator app and keep the recovery codes.

## Content

1. **Password** – one sentence on what happens, field “Current password”, “Show password”.
2. **Authenticator app** – the key in groups of four with “Copy key” on a card, the QR code, then the field “6-digit code”. The order depends on the width:
   - Below 840 px, where the authenticator app is usually on the same phone: “Copy the key and add it to your authenticator app as a new account.”, the card, then “Show QR code” (`plain`, chevron, closed at first; open: “Hide QR code”), then the field, which is visible without scrolling at 390 × 844.
   - From 840 px: “Scan the QR code with your authenticator app.”, the QR code, “Or enter this key by hand”, the card, then the field.
3. **Recovery codes** – the ten codes, shown once, on a card in two columns that are read row by row (together in the middle of the card; one column where two do not fit; a code never breaks), with “Copy” and “Download”, and the note “Keep these codes outside your phone, for example on paper or in a password manager. Without them you cannot sign in if you lose the phone. Each code works once, and FinTrack shows them only now.”

## Action

Primary action (`filled lg block`): “Continue” → “Turn on” → “I have saved the codes”.

## Rules

- Two-factor sign-in counts only after the first right code. Closing the sheet before that changes nothing.
- The last step closes only with “I have saved the codes”. X, Escape, a swipe, a tap outside and browser Back ask first: “Close without saving the codes?” – “Back to the codes” / “Close anyway”. Reloading or closing the tab shows the browser's own question.
- Turning it on replaces this session (new CSRF token) and signs out every other device; the sheet says so before “Turn on”, and S15 reads its sessions again.
- Key, QR code content and recovery codes live in this sheet only: never in storage, the service-worker cache, the address or a log. They are dropped when the step ends or the sheet closes.
- Every button is a `block`, whose label wraps at 320 px instead of being cut (Pane Button). “Copy” and “Download” share a row while both fit.
- Crossing 840 px (rotating a tablet) keeps what was typed and the focus in the code field. The order on the screen is the order in the DOM.
- QR code: computed in the browser (library `qr`, loaded when the code is shown) and drawn as SVG, black on a white quiet zone in light **and** dark mode, because apps read dark on light. It has an accessible name; the key as text is the alternative. If the library cannot be loaded, the key stays and a note says so.
- “Download” saves a text file (`fintrack-recovery-codes.txt`) made in the browser. “Copy” says so with a toast; if copying is not possible a toast asks to select the text.
- Focus: the password step moves it to the field; the authenticator app and the recovery codes to their heading, so that a screen reader starts with what to do.
- A field that gets the focus scrolls clear of the bottom edge with its label and error (WCAG 2.4.11), here and in every other sheet with one action at the bottom edge: a scroll margin in `src/styles.css`. A banner above the action takes up part of the room for the error.
- An empty password is not sent, because the API would count it as a wrong one: “Fill in this field.” at the field, with the focus and announced at every try.
- Errors: wrong password or code at the field; `429` as a `warning` above the field, as on [A06](A06-enter-code.md); `409 MFA_ENROLMENT_EXPIRED` (the key was not confirmed within an hour) back to the password with the text of the error; `409 MFA_ALREADY_ENABLED` (set up in another tab) the text of the error, S15 reads the state again.
- Offline: the primary actions are disabled, with the offline line above the buttons; session expired: [D02](D02-dialog-sign-in-again.md) (E5).

## Data

- `POST /api/me/mfa/enrolment` (`{ currentPassword }`) → `{ secret, otpauthUri }`
- `POST /api/me/mfa/enrolment/confirm` (`{ code }`) → `{ recoveryCodes }`, then a new CSRF token

Endpoints and fields: [API](../api.md).

## Pane components

Pane 0.3.0: `pn-sheet` (declarative), `.pn-sheet-actions`, `PnSheetOffline`, `pn-code-field` (code of the app), `pn-text-field` (password, recovery code), `pn-checkbox`, `button[pnButton]`, `pn-card`, `pn-banner`, `PnDialog.confirm()`, `PnToast.show()`.

FinTrack-own: the QR code (`ft-qr-code`, an SVG of the module matrix) and the steps in `features/mfa/`, shared with [A07](A07-required-two-factor-setup.md) and [B30](B30-two-factor-sign-in.md).

**Pane candidates:** `PnSheet.open()` with a way to ask before closing; `pn-text-field` announcing an error that appears while it has the focus, as `pn-code-field` does (the current password and the recovery code add a `role="alert"` line until then). Resolved by Pane 0.3.0: the field for one-time codes (`pn-code-field`) and a `pn-sheet` that keeps a focused field above its actions by itself (FinTrack's own scroll margins are gone).

## Implementation status (two-factor sign-in, 2026-12-14)

- Built in `features/mfa/set-up-sheet.ts`; `StepSheet` (`step-sheet.ts`) holds what B29 and B30 share: asking before it closes, forgetting key and codes after the exit motion, closing when the session ends.
- If the sheet is closed while the first code is being checked, it opens again with the recovery codes: two-factor sign-in is on then, and the codes exist only in this answer. Leaving S15 meanwhile waits for the answer and then asks.
- There is no link that opens the authenticator app on the same phone, because the key would be part of an address; “Copy key” is the way there.
