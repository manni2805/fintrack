# States: loading, empty, offline, error

Source: screen catalogue → group “States” (Z01–Z13) and the prototype (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08. Rules: Pane brand book “Feedback and loading”; [ADR 0005](../../adr/0005-re-login-during-input.md) (E5) and [ADR 0014](../../adr/0014-offline-read-only.md) (offline).

## Loading

- Show nothing for the first second; afterwards a `pn-skeleton` in the shape of the content (Z05, Z06); the area sets `aria-busy`. Buttons show `loading` after 300 ms. Once shown, a loading state stays at least 500 ms so it does not flash (FinTrack's choice; `delayedLoading()` with `LOADING_DELAY.content` / `LOADING_DELAY.button`).
- With a connection, data always comes fresh from the server; the app keeps the last state of the signed-in user for offline reading ([ADR 0028](../../adr/0028-offline-cache-in-the-app.md)).

## Empty

`pn-empty-state` with at most one action.

| Page                    | Title                       | Text                                                                                                                                                     | Action                                                                                               |
| ----------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| S01 Overview (Z08)      | Welcome to FinTrack         | Add an account to see your total balance, and create your first savings goal.                                                                            | Add account (`tinted`) – a savings goal needs an account, so it is created afterwards via “+” on S02 |
| S02 Savings goals (Z09) | No savings goals yet        | Create a goal and watch your savings grow.                                                                                                               | Create savings goal                                                                                  |
| S06 Accounts (Z10)      | No accounts yet             | Add your accounts and enter the balances yourself – for example a checking account, a savings account or a piggy bank.                                   | Add account                                                                                          |
| S09 Exemption (Z11)     | No tax exemption orders yet | With exemption orders, interest and dividends stay tax-free up to the saver’s allowance – €1,000.00 per person, €2,000.00 for a jointly assessed couple. | Add order                                                                                            |
| S08 Transactions (Z12)  | No transactions yet         | Deposits and withdrawals of your savings goals appear here.                                                                                              | –                                                                                                    |
| S18 Notifications (Z13) | No notifications            | Reminders about savings rates, goals coming due, your exemption and activity in the household appear here.                                               | Set up notifications                                                                                 |
| Filter without results  | No results                  | –                                                                                                                                                        | Reset filters                                                                                        |

German texts: the Transloco file `de.json`.

## Offline (FinTrack: read-only)

- `pn-banner tone="warning"` at the top of every page’s content: “You are offline” / “As of: today, 00:29. You can make changes again once you are online.” (Z01). The time is that of the oldest answer the page shows (`ft-offline-banner`); without any the sentence stands alone.
- **FinTrack does not answer although there is a network** (it is not running, or cannot be reached from here) is the same state with another line: “FinTrack can’t be reached” / “As of: today, 00:29. You can make changes again once FinTrack answers.” Everything below holds for both. The app asks again by itself; then the banner goes and the page reads its data again.
- A start without an answer opens the app with the last user of this device. If there is nothing to show, the page “FinTrack can’t be reached” with “Try again” opens.
- Sheets: primary action disabled, above it a line with `wifi-off` “You are offline. You can make changes again once you are online.” (Z02; Pane's `PnSheetOffline`, first in the actions, with an `id` that the disabled primary action names in `aria-describedby`). `plain` buttons (Back) and closing stay.
- Read-only actions remain: filters, navigation to pages that were already loaded. **Export is online-only** (Z03 changed): the export button is disabled with the same sentence ([ADR 0004](../../adr/0004-pdf-export-in-the-backend.md)).
- Actions outside sheets (menu items such as Delete, switches): `PnToast.show()` with tone `warning` and the same sentence; nothing is saved, nothing is queued.
- Signing out offline (Z04): the dialog names the consequences; switching household is blocked offline because it clears the cache.
- Pages not loaded yet, offline: `pn-empty-state` with `icon="wifi-off"` “Not available offline” – “This page hasn’t been opened yet.” with “Back” (not on the start page). A list whose filter or next page was not opened says “These entries haven’t been opened yet.” in its place and never looks empty; S13 says “Invitations are not available offline.”, as they are never kept. The pages of the administration ([S30](S30-administration.md)) say “Administration is only available online.”, for the same reason.
- The offline cache belongs to the signed-in user, is cleared on sign-out, session expiry and user change, and is discarded after 30 days. What is kept and what never is: [ADR 0028](../../adr/0028-offline-cache-in-the-app.md).
- Language and theme switches work offline (texts are bundled with the app) and stay on the device.

## New version

After an update of the server an open app still runs the version before it. The service worker loads the new one in the background; then `ft-update-banner` stands at the top of the page, below the header:

- `pn-banner tone="info"` “A new version is ready” – “Reload to use it now. Otherwise it starts the next time you open FinTrack.” with “Reload” and “Later”. “Later” hides it until the next new version or start.
- `pn-banner tone="warning"` “FinTrack is no longer complete on this device” – “Some files of the app are missing. Reload to fetch them again.” with “Reload”, when the browser has removed files of the app that the server no longer has either.
- FinTrack never reloads by itself, and “Reload” does nothing while a sheet, a dialog or a menu is open.
- The banner waits while S15 has a name that is not saved, and offline it leaves the place to the offline banner: at most one of the two. A page with a banner of its own (S09, shared) can show both.
- Only in the signed-in frame. The pages before the sign-in have forms and one-time links that a reload would lose; they get the new version with the next start.
- FinTrack looks for a new version at every start, and when it comes back to the foreground, at most once per hour.

A banner and not a toast: it is a state that stays, and the next toast would replace it (Pane Banner, Toast).

## Errors

- Saving failed (Z07): `pn-banner tone="danger"` “Not saved” – “Saving didn’t work. Your entries are kept.” with the action “Retry”, directly above the buttons in the sheet.
- Field errors appear at the field (`error` of the Pane control, `aria-invalid`), not in a toast.
- After a failed try the focus goes to the first field with an error; if no field is to blame, back to the button (`errorFocus()`, `building-blocks/error-focus/`).
- Session expired (401): the re-login dialog [D02](D02-dialog-sign-in-again.md) opens over the current page or sheet; the input stays in memory only and is saved after sign-in, except for deleting the user account ([B26](B26-delete-account.md)) and for leaving or dissolving a household ([S13](S13-household.md)): there the sheet or a toast says that nothing has happened yet, and the user decides again; if a different user signs in, the input is discarded, the caches are cleared and S01 opens (E5).
- The session ends here while a request is running or waiting for D02 (signed out, “Discard input”, another user took over): the app no longer waits for the answer and shows no error, neither in a sheet, which closes, nor as a toast on the next page.
- No permission (403): toast “You don’t have permission for this in this household.”
- A page only for the administrator of the instance ([ADR 0030](../../adr/0030-instance-administration.md)): `pn-empty-state` with `icon="lock"` “No access” – “Only the administrator of this instance can see this page.” The app sends no request then. If the API answers `403 FORBIDDEN` because the role has gone to somebody else, the app reads the session again and shows the same (`ft-admin-state`).
- Not found or another household’s data (404): `pn-empty-state` “Not found” with a way back.
- Too many attempts (429): message with the waiting time.
