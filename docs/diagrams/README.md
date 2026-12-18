# Diagrams

Every diagram of FinTrack is a [D2](https://d2lang.com) file in this folder, rendered with the TALA layout engine to an SVG next to it. Render with `pnpm docs:diagrams`; CI runs `pnpm docs:diagrams:check` and fails if an SVG does not match its source. Files starting with `_` are shared imports, not diagrams.

| Diagram                                            | Shows                                               | Used in                                           |
| -------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------- |
| [context.d2](context.d2)                           | FinTrack and its neighbours                         | [arc42 §3](../architecture/03-context.md)         |
| [building-blocks.d2](building-blocks.d2)           | web, api, shared, database                          | [arc42 §5](../architecture/05-building-blocks.md) |
| [deployment.d2](deployment.d2)                     | Docker Compose stack behind the self-hoster's proxy | [arc42 §7](../architecture/07-deployment.md)      |
| [runtime-sign-in.d2](runtime-sign-in.d2)           | sign-in with session cookie and CSRF token          | [arc42 §6](../architecture/06-runtime.md)         |
| [runtime-sign-in-mfa.d2](runtime-sign-in-mfa.d2)   | sign-in with a second factor, the pending sign-in   | [arc42 §6](../architecture/06-runtime.md)         |
| [runtime-relogin.d2](runtime-relogin.d2)           | E5: session expires while a form is open            | [arc42 §6](../architecture/06-runtime.md)         |
| [runtime-offline-read.d2](runtime-offline-read.d2) | reading data offline from the per-user cache        | [arc42 §6](../architecture/06-runtime.md)         |
| [runtime-daily-run.d2](runtime-daily-run.d2)       | the daily run: savings rates, then the reminders    | [arc42 §6](../architecture/06-runtime.md)         |
| [erm.d2](erm.d2)                                   | entity relationship model                           | [data model](../reference/data-model.md)          |

## Shared style

[`_style.d2`](_style.d2) is copied **unchanged** from the Pane repository (`manni2805/pane`, file `docs/diagrams/_style.d2` at tag `v0.3.0`, the Pane release FinTrack uses; unchanged since `v0.1.0`). Every diagram imports it with `...@_style` at the top. Do not edit the copy: change it in Pane and copy the new version here, then re-render every diagram.

The comment inside the file says that text is set in Geist. FinTrack renders with the font built into D2 instead, because the published Pane package ships Geist only as a variable WOFF2 font and D2 embeds TTF files only; see [arc42 §8 → Diagrams](../architecture/08-concepts.md#diagrams).
