# A01 · Welcome

Source: screen catalogue → A01 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                                                                      |
| ---------------- | -------------------------------------------------------------------- |
| Route (proposal) | `/welcome`                                                           |
| Navigation       | No session required; entry point of the app. No tab bar, no sidebar. |

## Purpose

First screen without a session: create an account or sign in.

## Layout

- App icon and the name “FinTrack”, one sentence (“Save purposefully for what matters to you – on your own or together as a household.”).
- Three benefits with icons: savings goals with progress, savings rates that book themselves, exemption at a glance.
- Primary action “Create account” (`filled`), below it “Sign in” (`tinted`).
- Footer: language switch (globe icon, shows the _other_ language: “English” / “Deutsch”).

## Actions

- Create account → A02
- Sign in → A03
- Language switch → switches DE ⇄ EN immediately, stored on the device

## Rules

- While no user exists, every route redirects to [A00](A00-instance-setup.md) (`GET /api/config` → `setupRequired`).
- “Create account” is shown only in registration mode `open`; in `invite` mode A01 says “New accounts here are by invitation only.”, in `closed` mode “Sign-up is closed on this FinTrack.”, and offers only “Sign in”. It never says that a household invitation may still be a way in: strangers must not learn that ([ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md)).
- If an e-mail from the last sign-in is known, the app opens A03 directly with the e-mail pre-filled.
- Offline: banner “You are offline. You need an internet connection to sign in.”; both buttons stay enabled, the error appears on A02/A03.
- Language before sign-in: stored on the device (`localStorage`), default = device language (German if it starts with `de`, otherwise English). See `_foundations.md` → Language.

## Data

- `GET /api/config` (setup required, registration mode)

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `button[pnButton]` (`filled`, `tinted`, `plain`), `pn-banner`.

Language switch (decided by the owner on 2026-12-08: a globe button, not a `pn-segmented`): FinTrack's `ft-language-switch`, a `button[pnButton]` (`plain`, `icon="globe"`) whose visible text is the other language in its own spelling and which carries that language's `lang` attribute, as the brand book asks for a language switch. No `aria-label` and no tooltip: the visible text is its name (a tooltip never appears on touch). It calls `LanguageService.use()`, which switches Transloco, Pane and `<html lang>` together. S16 keeps its `pn-segmented`.

## Open points / notes

- The “Prototype” button exists only in the prototype – drop it.

## Implementation status (first slice, auth UI)

- Built in `features/auth/welcome-page.ts`, route `/welcome`, the start page without a session.
- "Create account" (`filled`) and "Sign in" (`tinted`) in mode `open`; in `invite` and `closed` a sentence that says what the mode means and "Sign in" as the only (`filled`) action.
- Deferred: the app icon above the title (no asset yet). The rule "the last e-mail opens A03" is not built (open question on remembering an e-mail address on the device).

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Heading: FinTrack
- Button: Create account (filled)
- Button: Sign in (tinted)
- Button: Deutsch (plain)
- Button: Prototype (plain)
