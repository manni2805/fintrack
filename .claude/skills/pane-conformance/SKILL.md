---
name: pane-conformance
description: Check UI changes in apps/web against the brand book and component docs of the published Pane package and produce a conformance report with Pane candidates for the PR. Use for every change to screens, components, styles or texts in apps/web.
---

# Pane conformance check

Rules: CLAUDE.md rule 7. The UI under review is `git diff develop...HEAD -- apps/web`.

## 1. Find the binding Pane version

- The installed package: `node_modules/@manni2805/pane/package.json` → `version`. It must equal the exact version in `apps/web/package.json` (no range, rule 4).
- The specification version it implements: `PANE_SPEC_VERSION` exported by the package.
- Check against **this version only** – never against the Pane `develop` branch or a newer release.

## 2. Sources

From the installed package (`node_modules/@manni2805/pane/`):

- `README.md`, `src/public-api.ts` – the components, directives and helpers that exist;
- `styles/tokens.css`, `styles/components.css` – the tokens and `pn-` classes markup may use.

From the Pane repository at the tag of that version (`https://github.com/manni2805/pane/tree/v<version>/docs`, raw files under `https://raw.githubusercontent.com/manni2805/pane/v<version>/…`; in a local Pane checkout `git show v<version>:<path>`):

- `docs/explanation/brand-book.md` – colour and tokens, glass and what may sit on it, typography (Geist, numerals with tabular figures), spacing, radii, forms, motion, charts, feedback, tone and copy, language;
- `docs/explanation/accessibility.md`;
- `docs/reference/components/<Component>.md` – what the consumer provides and the rules of use;
- `docs/reference/angular-components.md` – inputs, outputs, slots;
- `docs/reference/tokens.md`, `docs/reference/icons.md`, and the how-to guides for theming, accent colour, language and forms.

FinTrack's own sources: the screen descriptions in `docs/reference/screens/` and decisions E3, E5 and E6 in `CLAUDE.md`. Where the FinTrack specification and the published Pane package disagree, **Pane wins**; report the difference.

## 3. Checklist

For every changed screen or building block, answer each item with ✅, ❌ (with file:line and the rule) or n/a:

1. **Pane first** – every element that Pane provides (button, field, select, sheet, dialog, list, amount, progress, chart, empty state …) uses the Pane component; nothing of Pane is re-implemented, copied or restyled in FinTrack.
2. **API** – inputs, outputs, slots and values used as documented for that version; no private or undocumented API, no reaching into Pane internals.
3. **Markup and classes** – `pn-` classes only as `components.css` defines them; no overrides of `pn-` classes, no `::ng-deep` into Pane components.
4. **Tokens** – colours, spacing, radii, sizes, layers and type only via Pane CSS variables and type classes; no hard-coded values in FinTrack styles.
5. **Text colour, contrast and glass** – only the colours the brand book allows on each surface.
6. **Focus** – visible focus ring as specified; logical tab order; focus returns after sheets and dialogs close.
7. **Keyboard and ARIA** – roles, names and states for FinTrack's own building blocks; Pane components are not given conflicting ARIA.
8. **States** – loading, empty, error, disabled and **offline (read-only: write actions disabled with an explanation)**; touch targets at least the Pane touch size.
9. **Motion** – respects `prefers-reduced-motion` and the Pane reduced-motion setting.
10. **i18n** – every text via Transloco in `de` and `en`; Pane built-in texts follow the active language; numbers, dates and amounts in `de-DE` / `en-GB`, currency EUR, amounts from integer cents; user content never translated.
11. **Themes and accents** – correct in light and dark and in every Pane accent (E3: `system` default).
12. **Screen catalogue** – matches `docs/reference/screens/<screen>.md` (layout, order, texts, actions; E6 for sheet B15).
13. **Tests** – component tests cover the behaviour; E2E runs in the `de` and `en` projects.

## 4. Pane candidates

Something the screen needs that Pane does not provide is **never built silently** in FinTrack. List it as a Pane candidate for the owner: what is missing, where it is needed, which Pane docs were checked, and the proposed interim solution (if any) – the owner decides. FinTrack's own building blocks (goal card, section header, amount field, household switcher, filter bar) stay in FinTrack; list them as candidates only if they are generic.

## Output

A Markdown section for the PR body:

```
### Pane conformance
Checked against @manni2805/pane <version> (spec <PANE_SPEC_VERSION>), brand book and component docs at tag v<version>, and docs/reference/screens/<screen>.md.
| # | Item | Result |
|---|---|---|
| 1 | Pane first | ✅ |
…
Deviations: none / list with justification.
Differences between the FinTrack specification and Pane: none / list.
Pane candidates: none / list.
```
