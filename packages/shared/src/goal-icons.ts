/**
 * The icons a savings goal can have, in the order of the icon picker (B01). `goal.icon` stores one
 * of these names (data model), so **never rename or remove one**; a new one needs no migration. The
 * drawings are in the web app: FinTrack's own icons, and Pane's `heart`, `star`, `camera` and
 * `globe`.
 */
export const GOAL_ICONS = [
  'target',
  'plane',
  'car',
  'bike',
  'house',
  'gift',
  'shield',
  'umbrella',
  'graduation-cap',
  'laptop',
  'heart',
  'star',
  'piggy-bank',
  'music',
  'paw',
  'sofa',
  'shopping-bag',
  'heart-pulse',
  'camera',
  'globe',
] as const;

export type GoalIcon = (typeof GOAL_ICONS)[number];
