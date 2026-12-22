import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_VIEWS, HOME_SECTIONS, pageViews } from './page-views.js';

describe('pageViews', () => {
  it('shows the first three sections of the overview by default', () => {
    expect(HOME_SECTIONS.filter((section) => DEFAULT_PAGE_VIEWS.home[section])).toEqual([
      'keyFigures',
      'goalsDue',
      'recentBookings',
    ]);
    expect(Object.keys(DEFAULT_PAGE_VIEWS.home)).toEqual([...HOME_SECTIONS]);
  });

  it.each([[undefined], [null], ['home'], [[]], [{}], [{ home: null }], [{ home: [true] }]])(
    'answers the defaults for %j',
    (stored) => {
      expect(pageViews(stored)).toEqual(DEFAULT_PAGE_VIEWS);
    },
  );

  it('keeps what the user chose and drops what does not fit', () => {
    const stored = {
      home: { goalsDue: false, savedOverTime: true, keyFigures: 'no', forecast: true },
      retired: { x: true },
    };
    expect(pageViews(stored)).toEqual({
      home: { ...DEFAULT_PAGE_VIEWS.home, goalsDue: false, savedOverTime: true },
    });
  });

  it('answers an own copy', () => {
    pageViews({}).home.goalsDue = false;
    expect(DEFAULT_PAGE_VIEWS.home.goalsDue).toBe(true);
  });
});
