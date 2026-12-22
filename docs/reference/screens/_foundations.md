# Foundations for all pages

Applies to every page in this folder. Source: the groundwork of 30 Nov 2026 (prototype “FinTrack – Referenz v1”, written against Pane specification 3.17.0), corrected on 2026-12-08 for the published package `@manni2805/pane` 0.1.0 (specification 3.17.4) and updated the same day for `@manni2805/pane` 0.2.1 (specification 3.18.0) and on 2026-12-15 for **`@manni2805/pane` 0.3.0** (specification 3.22.0). Where a page and the Pane package disagree, the package wins.

## Navigation

- Shell: `pn-app-shell` with `PnNavItem`s – tab bar below 840 px, narrow rail 840–1199 px, expanded sidebar from 1200 px. “More” is `desktop: false`; Household, Administration and Settings are `mobile: false`.
- Phone (< 840 px): tab bar with Overview, Goals, Accounts, Tax exemption, More. “Goals” is the short name of “Savings goals” in the tab bar only (`nav.goalsTab`); the sidebar and the page say “Savings goals”, and German has “Sparziele” everywhere. Badge on “Accounts” = accounts with “Check balance”. So that all five tabs stand inside the bar, their least side padding is `space-1` up to 400 px and 1 px up to 359 px (Pane: `space-2`); the type stays 11 px.
- 840–1199 px: narrow sidebar (icons only, hover label); switching household as on the phone, below the page title.
- Sidebar head (`[pnHeader]`): the app mark first, then the name “FinTrack”; the narrow rail shows only the first element, the mark. The logo (`ft-app-mark`) is the piggy bank icon in `on-accent` on a 32 px `accent` tile with `radius-xs`, as in the reference prototype; it follows the chosen accent and dark mode. The household switcher follows from 1200 px.
- From 1200 px: sidebar with the household switcher at the top (`[pnHeader]`), groups “Manage” (Household, and Administration for the administrator of the instance) and “App” (Settings), profile with the initials at the bottom (`[pnFooter]`).
- Tab roots: `pn-nav-bar mode="large"` (`h1`); FinTrack switches to the compact bar on scroll. Sub-pages: `pn-nav-bar mode="inline"` with Back, centred title, actions on the right; the bar surface fades in after ~24 px of scrolling, and `space-4` keeps the content clear of the bar. Both are `ft-page-header` (`large` for tab roots): below 840 px the bars reach the screen edges; the compact bar of a tab root fades in over the content after 44 px and repeats the title without being a heading. A page that the sidebar opens directly (S13, S15, S16, S30; `inSidebar`) is a tab root from 840 px – large title, no Back, its actions at the height of the title, scrolling away with it – and a sub-page with Back to More below. Content for `pnTrailing` (the icon group) and, below a large title, `pnSubtitle` (the household link) is given to `ft-page-header`; on a tab root it sits at the large title and scrolls away with it.
- The household switcher on the phone and the rail sits in the nav bar's `[pnSubtitle]` slot below the large title (FinTrack-own content).
- Always a `pn-icon-group` on the right of the header: bell (notifications, count as `badge`) plus at most one more icon (“+”, “…” More actions, or Export). Edit lives in the “More actions” `pn-menu`.
- List rows that navigate use `(click)` with `Router.navigate` (`pn-list-row` does not detect `routerLink`).
- Sheets have no route of their own; detail pages do (deep links from notifications). Opening a record of a household that is not active switches the active household first (online only).
- Before sign-in: while no user exists, every route leads to [A00](A00-instance-setup.md), which goes on to [A08](A08-you-are-the-administrator.md) once; invitation links lead to [A05](A05-accept-invitation.md).

## Language

- German and English. All UI text comes from the Transloco files (`apps/web/public/i18n/de.json`, `en.json`); no hard-coded strings in templates. Details: [i18n](../i18n.md).
- First launch: device language (`navigator.languages[0]` starts with `de` → German, otherwise English).
- Switch: Settings (S16, `pn-segmented` Deutsch / English with `lang` per option) and the pages before sign-in (A01, A00: the globe button `ft-language-switch` with the `lang` of the language it shows, decided by the owner on 2026-12-08). Takes effect immediately without a reload.
- Stored: before sign-in on the device (`localStorage` key `fintrack-lang`), after sign-in in `user_preferences.language_code` (wins over the device). `LanguageService.use()` stores every choice as `de` or `en`; at start `useStartLanguage()` takes the stored choice, else the device language (which is not stored). Any other stored value is ignored; a blocked or full storage falls back to the device language, and a choice then holds for the visit only. Applying the account preference after sign-in belongs to the auth UI (a TODO in `LanguageService` marks the place).
- The `LanguageService` switches Transloco and Pane together through **`PnI18n.setLang()`**, which also sets `<html lang>`. Setting `<html lang>` by hand does not update Pane.
- User data (names of goals, notes, households) is never translated.

## Formats

|                     | German (`de-DE`)                                                 | English (`en-GB`)                             |
| ------------------- | ---------------------------------------------------------------- | --------------------------------------------- |
| Amount              | `1.234,56 €`                                                     | `€1,234.56`                                   |
| Signed booking      | `+ 45,00 €` / `− 45,00 €` (narrow no-break space)                | `+ €45.00` / `− €45.00`                       |
| Percent             | `80 %`                                                           | `80%`                                         |
| Date (current year) | `28. November`                                                   | `28 November`                                 |
| Date (other year)   | `28. November 2025`                                              | `28 November 2025`                            |
| Relative            | Heute, Gestern, Vorgestern, Morgen                               | Today, Yesterday, 2 days ago, Tomorrow        |
| Due                 | noch 15 Tage · noch 5 Monate (ab 45 Tagen) · seit 3 Tagen fällig | 15 days left · 5 months left · due 3 days ago |
| Time                | `00:59 Uhr`                                                      | `00:59`                                       |

- Currency is always EUR; `en-GB` keeps the date order and 24-hour time familiar.
- Due texts: on the day “heute fällig” / “due today”; from 45 days on whole calendar months, rounded down; overdue always in days.
- Internally whole cents. `pn-amount` does not format: FinTrack's `FormatService` (reading `PnI18n.locale()`) produces the string, `pn-amount` only shows the cents small and muted. Charts and share bars get a EUR `format` function.
- Input accepts “1.234,5”, “1234,50”, “1234.5” in both languages (the last separator followed by 1–2 digits is the decimal separator), up to €999,999,999.99; details in [i18n](../i18n.md#implementation-details).

## Permissions in households

- Private household: everything allowed.
- Shared household: the matrix in [ADR 0011](../../adr/0011-household-permissions-and-isolation.md). Admins (“Manager”) can do everything; members with `can_edit` manage goals, rates, bookings and balances of the shared areas; accounts are changed only by their owner or an admin; a sharing switch (`share_*`) that is off hides that area from non-admins.
- Without permission the changing actions are missing (hidden, not disabled) – unlike offline, where they are disabled. The API answers 403 for a visible action without permission and 404 for another household's data.

## Feedback

- Done: `PnToast.show()` (e.g. “Deposit saved”), after deleting with an “Undo” action. One `pn-toaster` in the app; while the shell shows the tab bar (signed in, below 840 px) its `bottom` is `size-tabbar` + `space-6` (Pane Toast: above a `TabBar`); from 840 px, next to the sidebar, and before sign-in it keeps Pane's own distance from the bottom edge. Screen readers get the text from a live region in `app.html` that is there before any toast (`ft-toast-announcer`); Pane adds its `role="status"` together with the text (Pane candidate: a live region that stays). For a toast with an action it also says that the action is at the end of the page. “Undo” stays for 30 seconds ([S05](S05-transaction.md)).
- Irreversible: `PnDialog.confirm()` (alertdialog) with the safe action first; destructive actions use `variant="destructive"` – Pane has no red or filled-red button.
- Sheets: buttons stacked, all `lg block`, primary first, in `.pn-sheet-actions` (or `[pnActions]`). Offline the primary action is disabled and the offline line `PnSheetOffline` (`<p pnSheetOffline>`) comes first in the actions; the button names it in `aria-describedby` ([states](states.md)). A sheet opened with `PnSheet.open()` keeps its title until it closes, also after a language switch.
- Form controls such as chips, `pn-segmented`, `pn-radio-group` sit in a `pn-field-group` with a label. Exception (Pane brand book): a choice directly under a section header needs no field label; it is then named after the section (`label`) and linked to its hint with `aria-describedby` (S16). Chips used as a single choice: FinTrack keeps one selected value.
- `pn-empty-state` has one action.
- States: [states.md](states.md).

## Accessibility

- Exactly one level-1 heading per page (`pn-nav-bar` `heading`, default true).
- Icon buttons (`button[pnIconButton]`) with `label` and `pn-tooltip`. At the edge of the window its `side` points into the window (Pane Tooltip): `start` for the icons on the right of a page header, `bottom` for Back. The hidden label takes room in the layout, so with another side the page can be pushed sideways on a phone (Pane candidate: no room while hidden).
- “Show all” with a unique screen-reader label.
- `pn-progress-bar`, `pn-progress-ring`, `pn-switch`, `pn-radio-group` and charts need a `label`.
- Touch targets 44 px (`--size-touch`).
- English texts are usually shorter, German ones longer: test layouts at 320 px in German.

## FinTrack-own building blocks and Pane candidates

FinTrack-own (stay in FinTrack): goal card, goal header card, amount field (`pn-text-field` with “€” as `prefix` / `suffix`, parsed by `parseAmountToCents()`), household switcher, collapsible filter bar, icon picker, password rules checklist, `FormatService`, `LanguageService`, `ThemeService`, loading-delay helper, error-focus helper.

The building blocks live in `apps/web/src/app/building-blocks/`, each a standalone `OnPush` component with an `ft-` selector and its styles in `styles.css` ([ADR 0021](../../adr/0021-styles-without-nonce.md)). Decisions the pages left open:

- **Amount field** (`ft-amount-field`): a form control whose value is whole cents (`null` while empty or unreadable). Required, minimum and maximum are Angular validators in cents on the control; the field adds the error `amount` for text that is no amount and shows one message (invalid, required, “more than €0.00”, minimum, maximum) once the field was left. An `error` set by the page wins. A value set by the page is shown with two decimals in the current language; after a language switch an amount in the field is shown again in the new language (same cents), text that is no amount stays as typed. With `signed` (account balances) the checkbox “Overdrawn” / “Konto überzogen” below the field makes the amount negative, because the decimal keypad of iOS has no minus. A minus that is typed or pasted ticks the box and disappears when the field is left; clearing the box removes it. It is a `pn-checkbox`, not a switch: it takes effect only with “Save” (Pane Switch).
- **Goal card, goal rows, goal header card** (`ft-goal-card`, `ft-goal-list`, `ft-goal-header-card`): the percent is rounded down, so 100 % appears only when the target is reached; the bar is full from there on. The due line is “date · n days left”, or “No target date”. The goal rows compose the `pn-progress-bar` into the `[pnSubtitle]` slot of `pn-list-row` (no own row); as Pane clamps the subtitle to two lines, the due line and the amounts stay on one line each and end in an ellipsis. The goal card's name is a button inside a heading whose hit area covers the card.
- **Choice chips** (`ft-choice-chips`): Pane's chips as a single choice in a form, a `pn-field-group` in which exactly one chip is selected; a tap on the selected chip keeps it. Used for the target date (B01, B02) and the date of a booking (B03 to B05).
- **Choice list** (`ft-choice-list`): one choice out of a few as rows of a `pn-list`, each with a title and, if wanted, an explanation that wraps; the chosen `pn-list-row` is `selected` and has the tick. The rows are only the looks: each holds a visually hidden native radio, so there is one tab stop, the arrow keys work and the browser says what is chosen. The label covers the whole row, the row shows the focus ring, and the explanation describes its radio. A value the page refuses moves back. Used for who can sign up (S33).
- **Icon picker** (`ft-icon-picker`): a radio group of 20 icon buttons (each named by its translation), one tab stop, arrow keys with wrap-around, Home and End; below 840 px one row that scrolls sideways (with a thin scrollbar for a mouse), from 840 px the icons wrap; the arrow keys follow the same order in both; the page wraps it in a `pn-field-group`.
- **Password rules checklist** (`ft-password-rules`): the two rules of [ADR 0012](../../adr/0012-passwords-and-sessions.md); characters are counted as code points; a met rule shows `check`, an open rule `minus`, and each rule says “(met)” / “(not met)” to screen readers.
- **Loading delay** (`delayedLoading()`): 1 s for page areas, 300 ms for buttons ([states](states.md)); once shown, a loading state stays at least 500 ms.
- **Error focus** (`errorFocus()`): after a failed submit – refused by the form or by the API – the focus goes to the first field with an error, which scrolls it into view; when only the error above the button is left, back to the submit button, which loses the focus while it is disabled. It finds Pane's fields by `aria-invalid` and a `pn-field-group` by `data-invalid`, which the template sets. A button that is still disabled, because its loading state stays for a moment, gets the focus once it is enabled, unless the user has put it elsewhere. Used by B01 to B07, B09, B10 and B26.
- **Page focus** (`PageFocus.keep()`): after an action whose control is gone – a menu item whose page was left, “Undo” in a toast – the title of the page gets the focus, unless something else has it. The title only holds the focus in place of something better: for `isFocusLost()` it counts as lost, so a page that gives a row the focus again after its data (Back from S05 to S01, S04 or S08, from a target to S18; Back from S18 gives the bell its focus again) still can.
- **Route focus** (`provideRouteFocus()`, WCAG 2.4.3): after a navigation to another path – tab bar, sidebar, links, rows that open a sub-page, Back and Forward – the title (`h1`) of the new page gets the focus once it has rendered, without scrolling, so a screen reader says the page's name and Tab goes on from the top of its content. Not on the first page of the app load, and not when only the query or the fragment changes (filters of S08, year and holder pickers). The focus stays where it is when the new page has put it inside itself on purpose, and while a sheet or a dialog is open (they move the focus themselves). A title that comes only with the page's data gets the focus then, if it comes within 2 seconds.
- **Language switch** (`ft-language-switch`): see Language above; its visible text is its name, without a tooltip.
- **Household switcher** (`ft-household-switcher`): the active household's name (“Private” / “Privat” for the untouched private household) and a chevron (`trailingIcon`) as a `plain sm` button named “{name}, switch household” with `aria-haspopup="dialog"`. `placement="title"` sits in the nav bar's `[pnSubtitle]` and is hidden from 1200 px; `placement="sidebar"` sits in the `[pnHeader]` of `pn-app-shell` after the app mark, so Pane's narrow rail hides it – never in both places. It opens [B17](B17-switch-household.md) as a declarative `pn-sheet` and emits `choose` (another household's id) and `create`; the page switches and opens B18. With a single household it stays a button, because B17 still offers “Create household”. A long name ends in “…”, and so does the chevron (Pane's button has its icon only at the start).
- **Booking rows** (`ft-booking-rows`): the rows of bookings on S03, S04, S07 and S08. On the pages of one goal the title says what was booked (“Savings rate”, “Deposit”, “Withdrawal”); with `goalNames` it is the savings goal, and the line below says the rest. Dates are written as in `FormatService.relativeDay()`.
- **Filter bar** (`ft-filter-bar`): layout only, see [S08](S08-all-transactions.md). The control marked `ftFilterMain` (year) stays visible; every other projected control is collapsible. The “Filters · n” button (`tinted`) is a disclosure (`aria-expanded`, `aria-controls`, name “Filters · n active”) and exists only below 840 px; from 840 px all filters are open (three per row, from 1200 px one row). `count` and the model `expanded` come from the page.

Pane candidates (reported to the owner, never rebuilt silently): reorderable list (B24, deferred); the arrow of `pn-pagination` that keeps the focus when it is disabled on the first or last page (S08 moves the focus to the first entry until then); progress bar inside a list row (lower confidence; composed in the `[pnSubtitle]` slot until then); static Geist TTF files for diagrams; `pn-text-field` announcing an error that appears while it has the focus, as `pn-code-field` does (the recovery-code field and the current password of B29/B30 add a `role="alert"` line until then).

Resolved by Pane 0.2.1 (specification 3.18.0), used through the Pane API:

- Offline line in sheets → `PnSheetOffline` (`<p pnSheetOffline>` first in `.pn-sheet-actions`, `<p pnActions pnSheetOffline>` in a declarative `pn-sheet`).
- `lang` per `Segmented` option → `PnSegmentedOption.lang` (S16). The A01 switch is a `button[pnButton]` with the `lang` of the language it shows.
- Currency sign in `TextField` → `prefix` / `suffix` of `pn-text-field`: “€12.50” in English, “12,50 €” in German; the value stays the number without the sign.

Resolved by Pane 0.3.0 (specification 3.22.0), used through the Pane API:

- Section header → `pn-section-header` (`@manni2805/pane/section-header`): heading level 2–6 (default 2; level 2 in `title-2`, deeper levels in `title-3`), at most one action – the built-in “Show all” (`showAll` names what it shows for the screen-reader label “Show all {what}” / “Alle anzeigen: {what}”, `(showAllClick)`) or an own action in the `pnAction` slot, e.g. “Add …” `tinted sm`. FinTrack's `ft-section-header` is gone.
- Search → `pn-search-field` (S31): with an accessible name of its own (`aria-label`) next to the placeholder, which goes away while typing. The browser searches the list that is there; the text is not kept and not in the address, and a `role="status"` that stands there from the start says how many were found.
- Field for one-time codes → `pn-code-field` for the six digits of the authenticator app (A06, A07, B29, B30, D02): digits only, also from a pasted “123 456”, leading zeros kept, its error announced while it has the focus. Recovery codes stay a `pn-text-field`. FinTrack does not use `(completed)`: nothing is sent by itself (A06).
- Disabled `pn-list-row` → `disabled` (B17 offline rows: faded, no click or focus, still readable).
- Square logo variant of `pn-avatar` → `pn-avatar shape="square"` is the bank logo (the `BankLogo` of the pages): the household's own logo (its same-origin API URL from `BanksService.logoOf()`) shown whole, or, without one or when it does not load, up to two initials in `ink` on `surface-2`, `radius-xs`; it fills the `[pnIcon]` tile of a list row, `size="lg"` is 64 px for B27. In a row it is decorative (the row names the bank): `[initials]="bankInitials(name)"` and no `name`; standing alone it gets the `name`. FinTrack's `ft-bank-logo` is gone.
- `pn-sheet` keeps a focused field with its label and two lines of hint or error above its actions (WCAG 2.4.11); FinTrack's own scroll margins are gone.
- Block button labels wrap to two lines in Pane; FinTrack had no CSS of its own for that.
- Secondary entry points: the web app imports every Pane component from its own entry point (`@manni2805/pane/button`, …, `@manni2805/pane/core`); ESLint forbids the barrel `@manni2805/pane` outside specs, so lazy pages keep their components out of the initial bundle. For the same reason the toaster and D02 are deferred in the root component, and code that starts with the app imports values from `@fintrack/shared/error-code` and `@fintrack/shared/problem` instead of the barrel `@fintrack/shared`.
- Pane candidates from the accounts pages: `badgeLabel` on `PnNavItem` (`pn-tab-bar` has it; until then screen readers hear the badge of “Accounts” as “2 new”); a logo or initials per option in `pn-select` (B09).
- Pane candidates from the bank logos (S17, B27): a field or button to choose a file (a hidden `input type="file"` opened by a `pnButton` until then); a neutral ground for the square avatar, so that a transparent logo with a dark or a light drawing stays visible in both themes.
- Pane candidates from the sheet for deposits and withdrawals: changing the title of a sheet opened with `PnSheet.open()`, e.g. through `PnSheetRef` (B03, B04; a declarative `pn-sheet` until then); a group of `pn-chip` with a single choice (`ft-choice-chips` until then).
- Pane candidates from deleting with “Undo” (S05): a toast that does not run out while it has the focus or the pointer (WCAG 2.2.1; a fixed 30 seconds until then), a way to close it, a key that leads to its action, and its action as part of what is announced (`ft-toast-announcer` until then); `PnDialog` with a single button for something that only has to be read (a declarative `pn-dialog` until then).
- Not adopted yet (follow-up): `describedBy` of `pn-text-field` for the password rules checklist.
