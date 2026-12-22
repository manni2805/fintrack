import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_SECTIONS,
  DEFAULT_PAGE_VIEWS,
  EXEMPTION_SECTIONS,
  HOME_SECTIONS,
  PAGE_SECTIONS,
  pageViews,
} from './page-views.js';

describe('pageViews', () => {
  it('shows the first three sections of the overview by default', () => {
    expect(HOME_SECTIONS.filter((section) => DEFAULT_PAGE_VIEWS.home[section])).toEqual([
      'keyFigures',
      'goalsDue',
      'recentBookings',
    ]);
    expect(Object.keys(DEFAULT_PAGE_VIEWS.home)).toEqual([...HOME_SECTIONS]);
  });

  it('shows everything on the account and the exemption page by default', () => {
    // Stored names: a renamed section would lose what users chose.
    expect(ACCOUNT_SECTIONS).toEqual(['balance', 'details', 'goals', 'recentBookings']);
    expect(EXEMPTION_SECTIONS).toEqual(['distribution', 'usage', 'orders']);
    for (const page of ['account', 'exemption'] as const) {
      expect(Object.entries(DEFAULT_PAGE_VIEWS[page])).toEqual(
        PAGE_SECTIONS[page].map((section) => [section, true]),
      );
    }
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
      account: { goals: false, details: null, keyFigures: false },
      exemption: { usage: false },
      retired: { x: true },
    };
    expect(pageViews(stored)).toEqual({
      home: { ...DEFAULT_PAGE_VIEWS.home, goalsDue: false, savedOverTime: true },
      account: { ...DEFAULT_PAGE_VIEWS.account, goals: false },
      exemption: { ...DEFAULT_PAGE_VIEWS.exemption, usage: false },
    });
  });

  it('answers an own copy', () => {
    pageViews({}).home.goalsDue = false;
    pageViews({}).account.goals = false;
    expect(DEFAULT_PAGE_VIEWS.home.goalsDue).toBe(true);
    expect(DEFAULT_PAGE_VIEWS.account.goals).toBe(true);
  });
});
