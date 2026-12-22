# 0023 – ICU messages without eval: `intl-messageformat` behind an own Transloco transpiler

- Status: accepted
- Date: 2026-12-08
- Deciders: the owner (choice of library), Claude Code (verification)

## Context and problem statement

FinTrack's translation files use ICU messages: placeholders (`{saved} of {target}`) and plurals (`{n, plural, one {# day left} other {# days left}}`). Transloco's default transpiler understands neither; it needs a plug-in. The CSP has no `'unsafe-eval'` ([ADR 0013](0013-csp-and-security-headers.md)): a library that turns messages into code with `eval` or `new Function` fails in the browser. How does Transloco evaluate ICU messages under this CSP?

## Considered options

1. `@jsverse/transloco-messageformat` with `@messageformat/core`
2. FormatJS `intl-messageformat` behind an own `TranslocoTranspiler`
3. No ICU: plural keys split per form and chosen with `Intl.PluralRules` in code

## Decision outcome

Chosen option 2, because it keeps the ICU messages of the specification and needs no code generation.

- **Checked 2026-12-08:** `@messageformat/core` 3.4.1 compiles every message with `new Function(...nfArgs, fnBody)` (`lib/messageformat.js`, line 136), so option 1 would need `'unsafe-eval'`. `intl-messageformat` 12.2.1 and its dependencies (`@formatjs/icu-messageformat-parser` 3.5.23, `@formatjs/icu-skeleton-parser` 2.1.13, `@formatjs/fast-memoize` 3.1.8) contain neither `new Function` nor `eval`: they parse a message once and interpret the syntax tree.
- `intl-messageformat` is pinned to 12.2.1 (BSD-3-Clause; its dependencies MIT), released 2026-11-23, older than the 7-day minimum.
- `IcuTranspiler` (`apps/web/src/app/i18n/icu-transpiler.ts`) formats with the active locale (`de-DE` / `en-GB`), caches parsed messages, treats tags as text and returns the message unchanged if a parameter is missing, instead of throwing in a template.
- Amended 2026-12-22: the app loads `intl-messageformat` together with the translation file (`LazyIcuTranspiler`, awaited by `TranslocoHttpLoader`), not in the initial bundle. Nothing needs it before the texts are there, and no text is handed out before it has loaded. Initial bundle: 519.2 kB before, 484.0 kB after (126.5 kB and 118.0 kB transferred).
- A unit test formats a plural message with `Function` and `eval` replaced by functions that throw; the translation tests parse every message of both files and compare their placeholders.

### Consequences

- Good: no `'unsafe-eval'`; the translation files stay standard ICU; plural rules and numbers in `#` follow the locale.
- Bad: one more runtime dependency – the initial bundle grows from 379 kB to 414 kB (93 kB to 102 kB transferred) – and a small own transpiler to maintain.

## More information

- [i18n reference](../reference/i18n.md), [ADR 0013](0013-csp-and-security-headers.md), [ADR 0021](0021-styles-without-nonce.md)
