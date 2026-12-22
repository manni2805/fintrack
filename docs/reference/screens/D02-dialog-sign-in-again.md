# D02 · Dialog: sign in again

New dialog (2026-12-08) for decision E5, not in the prototype. Decision: [ADR 0005](../../adr/0005-re-login-during-input.md).

The second step (2026-12-14) comes from [ADR 0024](../../adr/0024-mfa-for-local-sign-in.md).

`pn-dialog` (alertdialog) over the current page or sheet; the sheet underneath stays open.

## Purpose

The session expired (API answered 401). Sign in again without losing the input of an open form.

## Text

Title “Please sign in again”, text “Your session has expired. Your entries are kept until you sign in.” The text of both steps has the size of a dialog's text (`t-subhead`, muted). Fields: E-mail (pre-filled, read-only), Password, “Show password”.

Second step, for an account with two-factor sign-in (answer `mfaRequired`): the same dialog, text “Enter the code your authenticator app shows for FinTrack.”, field “6-digit code”, and “Use a recovery code” (`plain`) below it, which switches the field as on [A06](A06-enter-code.md).

## Actions

Discard input (`default`, German “Eingaben verwerfen”) / Sign in (`primary`) – the safe action first, as Pane asks of every dialog. Discard input closes the dialog and the sheet, drops the input and opens A03.

The fields of each step are in one native `<form>`; “Sign in” and Enter in a field submit it.

## Rules

- Focus: the dialog opens in the password field, not on an action; the second step moves it to the code.
- The input stays in component memory only – never in `localStorage`, IndexedDB or the service-worker cache.
- After sign-in: fetch a new CSRF token, then send the original request again with the same client id (no duplicate).
- Exception: deleting the user account ([B26](B26-delete-account.md)) and leaving or dissolving a household ([S13](S13-household.md)) are not sent again. The sheet, or a toast on S13, says that the user is signed in again and that nothing has happened yet; the user decides again.
- The same user signs in again: the screen keeps what it showed. `GET /api/auth/me` of the new session may still hold older values than a choice whose write was waiting (an accent, the language); its appearance and language are not applied again, the replayed writes save the choice and their answers update the session.
- A different user signs in (other user id): discard the input, clear all caches, open S01.
- A 401 on a read (navigation) shows the same dialog without a replay.
- “Use a recovery code” is a `block` button: its label wraps at 320 px instead of being cut.
- Second step: the waiting requests are sent again only after the right code. Field, errors and `429` as on A06. If the sign-in expired (`401 MFA_SIGN_IN_EXPIRED`), the dialog returns to the password and says so.
- `mfaEnrolmentRequired` (the instance requires a second factor since then): setting it up does not fit into a dialog. The session ends here, the input is dropped, and A03 explains it; signing in there leads to [A07](A07-required-two-factor-setup.md).
- The account was deactivated meanwhile (`403 ACCOUNT_DEACTIVATED`): the session ends here as after “Discard input” – the input and the data for reading offline are gone –, and A03 opens and explains it.
- An empty password is not sent, because the API would count it as a wrong one: “Fill in this field.” at the field, with the focus and announced at every try; so is an empty code (“Enter the code.”).
- “Discard input” does nothing while the dialog signs in or checks the code, so the input cannot be thrown away after the sign-in was sent. Pane candidate: `disabled` for a `PnDialogAction`, so that the button also looks and reads disabled.
- Wrong password: field error “Email or password is incorrect.”; `429`: message with the waiting time.
- Offline a 401 cannot occur (no request reaches the server).

## Data

- `GET /api/auth/csrf`, `POST /api/auth/login`, `POST /api/auth/mfa/verify`

## Pane components

Pane 0.3.0: `pn-dialog` with `actions` (`kind` `primary` / `default`), `pn-text-field`, `pn-checkbox`; in the second step `pn-code-field` for the code of the app and `pn-text-field` for a recovery code.

Pane 3.20.0 / 3.21.0 (in Pane 0.3.0) describe this dialog: the one exception to “not for forms”, a short form that may ignore Escape, and the one-time code as its second step in the same dialog. FinTrack follows it since 2026-12-15: a native `<form>` around the fields of either step, “Sign in” as the `primary` action and “Discard input” as the safe one. One difference remains, because `pn-dialog` renders its actions outside the content and as `type="button"`: “Sign in” is not itself the submit button but asks the form to submit (`requestSubmit()`), and so does Enter in a field, as a browser submits a form with two text fields by itself only when it has a submit button. Pane candidate: a `PnDialogAction` that is the submit button of a form (`type: 'submit'` with the form's id).

## Implementation status (first slice, auth UI)

- Built as `features/auth/relogin-dialog.ts` (`pn-dialog`, opened by `ReloginService`). Every `401` of a signed-in request opens it; the request waits, its body stays in memory only, and it is sent again after re-login, unless it carries `NO_REPLAY` (`core/api/skip-relogin.ts`): then its caller gets the `401` while the user is signed in again. A different user signing in discards it, clears the cache and opens the start page (with the e-mail read-only this is a safety net); "Discard input" ends the session here and opens A03.
- A user change in another tab (sign-out and sign-in as someone else) is caught too: after `403 CSRF_INVALID` a signed-in request is sent again only if `GET /api/auth/me` still names the same user (or no session, which then opens D02); a different user takes over as above and the request is dropped.
- Deviation for the owner to confirm: a `401` on a read is sent again after re-login too (the page then shows its data instead of an error); the "same client id" replay waits for the first create endpoint, as no request of this slice creates anything.
- Escape does not close the dialog (it would lose the input silently). Since Pane 0.3.0 (specification 3.20.0) Pane allows exactly this: a dialog with the short form for signing in again that may ignore Escape; the difference reported earlier is resolved.

## Implementation status (two-factor sign-in, 2026-12-14)

- The second step is `features/auth/relogin-code-step.ts`, loaded when it is needed.
- Since Pane 0.3.0 (2026-12-15) the dialog itself is not in the initial bundle either: the root component defers it (`@defer (when relogin.open(); prefetch on idle)`), so its chunk is fetched when the browser is idle and kept by the service worker, and it is rendered once a session expires.
