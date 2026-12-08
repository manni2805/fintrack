# D02 · Dialog: sign in again

New dialog (2026-12-08) for decision E5, not in the prototype. Decision: [ADR 0005](../../adr/0005-re-login-during-input.md).

`pn-dialog` (alertdialog) over the current page or sheet; the sheet underneath stays open.

## Purpose

The session expired (API answered 401). Sign in again without losing the input of an open form.

## Text

Title “Please sign in again”, text “Your session has expired. Your entries are kept until you sign in.” Fields: E-mail (pre-filled, read-only), Password, “Show password”.

## Actions

Sign in (`primary`) / Discard (`default`). Discard closes the dialog and the sheet, drops the input and opens A03.

## Rules

- The input stays in component memory only – never in `localStorage`, IndexedDB or the service-worker cache.
- After sign-in: fetch a new CSRF token, then send the original request again with the same client id (no duplicate).
- A different user signs in (other user id): discard the input, clear all caches, open S01.
- A 401 on a read (navigation) shows the same dialog without a replay.
- Wrong password: field error “Email or password is incorrect.”; `429`: message with the waiting time.
- Offline a 401 cannot occur (no request reaches the server).

## Data

- `GET /api/auth/csrf`, `POST /api/auth/login`

## Pane components

Pane 0.1.0: `pn-dialog` with `actions` (`kind` `primary` / `default`), `pn-text-field`, `pn-checkbox`.
