# S17 · Banks & logos

Source: screen catalogue → S17 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

|                  |                   |
| ---------------- | ----------------- |
| Route (proposal) | `/settings/banks` |
| Navigation       | Sub-page of S16.  |

## Purpose

Sources and licences of the bank logos; upload your own logos.

## Layout

- List of all banks: logo or initials (FinTrack-own `BankLogo`), name, source (“Own logo” or “Initials”).

## Actions

- Bank → B27

## Rules

- **No bank logos are bundled.** Bank logos never go into the repository (each has its own licence and is a trademark). The prototype’s bundled free logos are dropped; a household can upload its own logo (B27). Whether a separately distributed logo pack is wanted later is an open product question.

## Data

- `GET /api/households/:hid/banks`

Endpoints and fields: [API](../api.md); tables: [data model](../data-model.md).

## States

Loading, empty, offline and error as in `states.md`.

## Pane components

Pane 0.1.0: `pn-nav-bar mode="inline"`, `pn-list` / `pn-list-row`.

FinTrack-own: `BankLogo`.

## Elements in the prototype (captured automatically, English UI, phone 390 px, demo data)

- Button: Back
- Heading: Banks & logos
- Button: Bell (count 3)
- Row: Sparkasse Simple Icons · CC0 1.0
- Row: Volksbank Raiffeisenbank Wikimedia Commons · Free to use (released via Wikimedia)
- Row: Deutsche Bank Simple Icons · CC0 1.0
- Row: Commerzbank Simple Icons · CC0 1.0
