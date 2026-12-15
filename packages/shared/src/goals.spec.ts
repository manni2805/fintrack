import { describe, expect, it } from 'vitest';
import {
  GOALS_PER_HOUSEHOLD,
  GOAL_NAME_MAX_LENGTH,
  MAX_GOAL_TARGET_CENTS,
  MAX_REPEAT_EVERY,
  MIN_GOAL_TARGET_CENTS,
  REPEAT_TYPES,
  REPEAT_UNITS,
} from './index.js';

describe('savings goals', () => {
  it('have the limits of the data model', () => {
    expect({
      GOALS_PER_HOUSEHOLD,
      GOAL_NAME_MAX_LENGTH,
      MIN_GOAL_TARGET_CENTS,
      MAX_GOAL_TARGET_CENTS,
    }).toEqual({
      GOALS_PER_HOUSEHOLD: 100,
      GOAL_NAME_MAX_LENGTH: 60,
      MIN_GOAL_TARGET_CENTS: 1,
      MAX_GOAL_TARGET_CENTS: 99_999_999_999,
    });
  });
});

describe('repeat rule', () => {
  it('has the types and units that are stored; none is renamed or removed', () => {
    expect(REPEAT_TYPES).toEqual([
      'none',
      'weekly',
      'monthly',
      'quarterly',
      'halfyearly',
      'yearly',
      'custom',
    ]);
    expect(REPEAT_UNITS).toEqual(['day', 'week', 'month', 'year']);
    expect(MAX_REPEAT_EVERY).toBe(999);
  });
});
