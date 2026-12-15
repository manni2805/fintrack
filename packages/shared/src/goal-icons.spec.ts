import { describe, expect, it } from 'vitest';
import { GOAL_ICONS } from './index.js';

describe('icons of savings goals', () => {
  it('has the names of the first version; they are stored, so none is renamed or removed', () => {
    expect(GOAL_ICONS).toEqual(
      expect.arrayContaining([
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
      ]),
    );
  });

  it('has unique names in kebab case', () => {
    expect(new Set(GOAL_ICONS).size).toBe(GOAL_ICONS.length);
    for (const name of GOAL_ICONS) expect(name).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });
});
