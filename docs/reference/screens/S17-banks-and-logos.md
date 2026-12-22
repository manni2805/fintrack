# S17 · Banks & logos

Source: screen catalogue → S17 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                   |
| ---------------- | ----------------- |
| Route (proposal) | `/settings/banks` |
| Navigation       | Sub-page of S16.  |

## Purpose

The banks of the catalogue and the household’s own logos; admins upload them.

## Layout

- List of all banks: logo or initials (`pn-avatar shape="square"`), name, source (“Own logo” or “Initials”).

## Actions

- Bank → B27

## Rules

- **No bank logos are bundled.** Bank logos never go into the repository (each has its own licence and is a trademark). The prototype’s bundled free logos are dropped; a household can upload its own logo (B27). Whether a separately distributed logo pack is wanted later is an open product question.

## Data

- `GET /api/households/:hid/banks`: `logoVersion` is null for “Initials”; the image is `GET …/bank-logos/:bankKey?v=<logoVersion>` ([API](../api.md#banks-and-their-logos))

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.3.0: `pn-nav-bar mode="inline"`, `pn-list` / `pn-list-row`, `pn-avatar shape="square"` for the bank logo (own logo or initials; decorative in `[pnIcon]` with `[initials]`, see [foundations](_foundations.md)).

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Banks & logos
- Button: Bell (count 3)
- Row: Sparkasse Simple Icons · CC0 1.0
- Row: Volksbank Raiffeisenbank Wikimedia Commons · Free to use (released via Wikimedia)
- Row: Deutsche Bank Simple Icons · CC0 1.0
- Row: Commerzbank Simple Icons · CC0 1.0
