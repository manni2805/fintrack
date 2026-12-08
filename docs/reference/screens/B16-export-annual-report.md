# B16 · Export annual report

Source: screen catalogue → B16 and prototype “FinTrack – Referenz v1” (both private, not part of the repository) · groundwork of 30 Nov 2026, imported and corrected on 2026-12-08.

Sheet (Pane `pn-sheet`, from the bottom on the phone, as a panel on desktop; opened with `PnSheet.open()`). Its buttons sit in `.pn-sheet-actions` (or the `[pnActions]` slot of a declarative `<pn-sheet>`): stacked, all `lg block`, primary first, sticking to the bottom while scrolling. Closed by X, swipe or a tap outside.

> **E2: UI proposal pending owner approval.** The tax exemption belongs to a person or a couple, not to the household ([ADR 0002](../../adr/0002-tax-exemption-per-person.md)). The data aspects below follow the per-person model; layout and flow are a proposal until the owner approves them.

## Purpose

Copy or export the exemption report as text.

## Content

- Switch per part of the report (summary, usage per bank, course, findings, recommendation, appendix)
- Switches “Charts as images”, “Black and white” (contradict a text copy; open: drop them, or let B16 also produce a PDF – decided with the exemption screens)
- Text preview

## Action

Primary action: “Copy” (`filled lg block`).

## Rules

- Online only: the report text comes from the API. Offline “Copy” is disabled with the offline line.

## Data

- `GET /api/exemption-years/:id/report?format=text&lang=…`

## Pane components

Pane 0.2.1: `pn-sheet` via `PnSheet.open()` with `.pn-sheet-actions`, `button[pnButton]` (`lg block`), `pn-list` / `pn-list-row` with `pn-switch`, `pn-text-area` (read-only preview).

Offline line: `PnSheetOffline` – `<p pnSheetOffline id="…">` first in `.pn-sheet-actions` (`<p pnActions pnSheetOffline>` in a declarative `pn-sheet`); the disabled primary action points at it with `aria-describedby`.

## Elements in the prototype (English UI)

- Heading: Export report 2026
- Button: Close
- Row: Summary
- Row: Usage per bank
- Row: Over the year
- Row: Findings
- Field: textarea:textarea
- Button: Copy (filled)
