# Architecture of FinTrack (arc42, lean)

This is the architecture documentation of FinTrack, structured after [arc42](https://arc42.org). It is kept short on purpose: sections 6 and 7 are brief, section 9 points to the ADRs. The functional specification (screens, data model, API) is in [`docs/reference/`](../reference/README.md).

| #   | Section                                      |
| --- | -------------------------------------------- |
| 1   | [Introduction and goals](01-goals.md)        |
| 2   | [Constraints](02-constraints.md)             |
| 3   | [Context and scope](03-context.md)           |
| 4   | [Solution strategy](04-solution-strategy.md) |
| 5   | [Building block view](05-building-blocks.md) |
| 6   | [Runtime view](06-runtime.md)                |
| 7   | [Deployment view](07-deployment.md)          |
| 8   | [Cross-cutting concepts](08-concepts.md)     |
| 9   | [Architecture decisions](09-decisions.md)    |
| 10  | [Quality requirements](10-quality.md)        |
| 11  | [Risks and technical debt](11-risks.md)      |
| 12  | [Glossary](12-glossary.md)                   |

Diagrams are D2 files in [`docs/diagrams/`](../diagrams/README.md), rendered to SVG with `pnpm docs:diagrams`.
