# 0006 – E6: Sheet B15 with "Save" only

- Status: accepted
- Date: 2026-12-07
- Deciders: the owner

## Context and problem statement

Sheet B15 (assessment of an exemption year) was the only sheet with "Cancel" and "Save" side by side. Pane's sheet rules stack buttons, all `lg` and `block`, primary first, and every sheet can be closed without a button. Does B15 keep a cancel button?

## Considered options

1. "Cancel" and "Save" side by side (prototype)
2. "Save" above "Cancel", both `lg block`
3. Only "Save"

## Decision outcome

Chosen option: "only Save" (`filled lg block`), because the sheet already closes by X, swipe or a tap outside, like every other sheet.

### Consequences

- Good: B15 follows the same pattern as all other sheets and Pane's `Sheet` rules.
- Bad: none known.

## More information

- Screen: [B15](../reference/screens/B15-assessment.md); Pane `Sheet.md`
