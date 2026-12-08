# Reference

The specification of FinTrack. Feature pull requests work from these pages and update them in the same pull request (`CLAUDE.md` rule 10).

| Page                         | Content                                                                                         | Status                                |
| ---------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------- |
| [Screens](screens/README.md) | one description per page, sheet and dialog; foundations and states                              | available                             |
| [Data model](data-model.md)  | tables, keys, household isolation, derived values, jobs; diagram [`erm.d2`](../diagrams/erm.d2) | available                             |
| [API](api.md)                | REST endpoints, permissions, errors, language rules                                             | available                             |
| [i18n](i18n.md)              | German and English: behaviour, Transloco and `PnI18n`, formats, glossary                        | available                             |
| OpenAPI document             | generated from NestJS once endpoints exist                                                      | planned                               |
| Configuration reference      | environment variables of the `api` and `web` containers                                         | planned (infrastructure pull request) |
| CLI commands                 | commands in the `api` container (reset link, app invitations)                                   | planned                               |

Imported from the groundwork on 2026-12-08 with the corrections of the review, decisions E1–E6 and the alignment with `@manni2805/pane` 0.1.0. Where these pages and the published Pane package disagree, the package wins; report the difference.
