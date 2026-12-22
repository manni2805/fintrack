# Reference

The specification of FinTrack. Feature pull requests work from these pages and update them in the same pull request (`CLAUDE.md` rule 10).

| Page                                 | Content                                                                                         | Status    |
| ------------------------------------ | ----------------------------------------------------------------------------------------------- | --------- |
| [Screens](screens/README.md)         | one description per page, sheet and dialog; foundations and states                              | available |
| [Data model](data-model.md)          | tables, keys, household isolation, derived values, jobs; diagram [`erm.d2`](../diagrams/erm.d2) | available |
| [API](api.md)                        | REST endpoints, permissions, errors, language rules                                             | available |
| [i18n](i18n.md)                      | German and English: behaviour, Transloco and `PnI18n`, formats, glossary                        | available |
| [OpenAPI document](api/openapi.json) | generated from NestJS (`pnpm api:openapi`); CI fails when it is out of date                     | available |
| [Configuration](configuration.md)    | environment variables of the `api` and `web` containers, secret files, PostgreSQL minimum       | available |
| [CLI commands](api.md#cli)           | commands in the `api` container (app invitations, reset links, second factor)                   | available |

Imported from the groundwork on 2026-12-08 with the corrections of the review, decisions E1–E6 and the alignment with `@manni2805/pane` 0.1.0; aligned with `@manni2805/pane` 0.2.1 on the same day and with `@manni2805/pane` 0.3.0 on 2026-12-15. Where these pages and the published Pane package disagree, the package wins; report the difference.
