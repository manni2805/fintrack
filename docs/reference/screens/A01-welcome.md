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
- “Create account” is shown only in registration mode `open`; in `invite` and `closed` mode A01 explains “Sign-up only with an invitation.” and offers only “Sign in” ([ADR 0010](../../adr/0010-instance-setup-and-registration-mode.md)).
- If an e-mail from the last sign-in is known, the app opens A03 directly with the e-mail pre-filled.
- Offline: banner “You are offline. You need an internet connection to sign in.”; both buttons stay enabled, the error appears on A02/A03.
- Language before sign-in: stored on the device (`localStorage`), default = device language (German if it starts with `de`, otherwise English). See `_foundations.md` → Language.

## Data

- `GET /api/config` (setup required, registration mode)

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.2.1: `button[pnButton]` (`filled`, `tinted`, `plain`), `pn-banner`.

Language switch: `button[pnButton]` (`plain`, `icon="globe"`) labelled with the other language in its own spelling and carrying that language's `lang` attribute, as the brand book asks for the switch; it calls `LanguageService` (FinTrack-own). Pane 0.2.1 also offers the switch as `pn-segmented` with `lang` per option (as on S16, Pane how-to “Switch the language”); whether A01 shows both languages that way instead of one button is open for the owner.

## Open points / notes

- The “Prototype” button exists only in the prototype – drop it.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Heading: FinTrack
- Button: Create account (filled)
- Button: Sign in (tinted)
- Button: Deutsch (plain)
- Button: Prototype (plain)
