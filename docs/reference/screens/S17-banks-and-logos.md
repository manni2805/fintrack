# S17 · Banks & logos

Source: screen catalogue → S17 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|            |                                                 |
| ---------- | ----------------------------------------------- |
| Route      | `/settings/banks`                               |
| Navigation | Sub-page of S16; `pn-icon-group` with the bell. |

## Purpose

The banks of the catalogue and the household’s own logos; admins upload them.

## Layout

- One or two sentences above the list: to which household the logos belong, and for a member who is no manager that only managers can change them.
- List of all banks: logo or initials (`pn-avatar shape="square"`), name (wraps), source (“Own logo” or “Initials”).

## Actions

- Bank → B27 (admins only; for other members the rows open nothing)

## Rules

- **No bank logos are bundled.** Bank logos never go into the repository (each has its own licence and is a trademark). The prototype’s bundled free logos are dropped; a household can upload its own logo (B27). Whether a separately distributed logo pack is wanted later is an open product question.

## Implementation status

- Built in `features/banks/banks-page.ts`. `BanksService` (`core/banks/`) holds the banks of the active household for every page that shows a bank: read once per household, again after a switch, when FinTrack is back and when this page opens. A logo that somebody else changes meanwhile shows after that.
- The address of a logo has its version, so an open page draws a replaced one. The service worker and the offline store do not keep the pictures. The list of banks is kept: offline the page still says “Own logo”, but shows the initials.
- The list is never empty: the catalogue is part of FinTrack.
- A logo is drawn on the `surface-2` of Pane's avatar in both themes. A transparent logo with a very dark drawing is hard to see in dark mode, one with a very light drawing in light mode; a neutral ground for logos is a Pane candidate. Until then a logo with its own background helps.

## Data

- `GET /api/households/:hid/banks`: `logoVersion` is null for “Initials”; the image is `GET …/bank-logos/:bankKey?v=<logoVersion>` ([API](../api.md#banks-and-their-logos))

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-nav-bar mode="inline"`, `pn-icon-group`, `pn-list` / `pn-list-row`, `pn-avatar shape="square"` for the bank logo (own logo or initials; decorative in `[pnIcon]` with `[initials]`, see [foundations](_foundations.md)).

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Banks & logos
- Button: Bell (count 3)
- Row: Sparkasse Simple Icons · CC0 1.0
- Row: Volksbank Raiffeisenbank Wikimedia Commons · Free to use (released via Wikimedia)
- Row: Deutsche Bank Simple Icons · CC0 1.0
- Row: Commerzbank Simple Icons · CC0 1.0
