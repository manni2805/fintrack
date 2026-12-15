import { convertToParamMap } from '@angular/router';
import { GOAL_ID, SAVINGS_ID, accountInfo, goalInfo } from '../../../testing/accounts';
import { filterParams, fitFilter, readFilter, readPage } from './booking-filter';

const read = (params: Record<string, string | string[]>) => readFilter(convertToParamMap(params));
const OTHER = '0193c000-0000-7000-8000-0000000000ff';

describe('the filters of S08 in the address', () => {
  it('reads every filter', () => {
    expect(
      read({
        year: ['2026', '2025'],
        month: '12',
        accountId: SAVINGS_ID,
        goalId: [GOAL_ID, OTHER],
        type: 'out',
      }),
    ).toEqual({
      year: [2026, 2025],
      month: [12],
      accountId: [SAVINGS_ID],
      goalId: [GOAL_ID, OTHER],
      type: 'out',
    });
    expect(read({})).toEqual({});
  });

  it('ignores what is unknown or broken', () => {
    expect(
      read({
        year: ['1999', '2200', '2026.5', '2e3', '', ' 2026'],
        month: ['0', '13', '-1', 'May'],
        accountId: ['1', '../../me', `${SAVINGS_ID}x`],
        goalId: '',
        type: 'IN',
        cycleNo: '1',
        pageSize: '100000',
      }),
    ).toEqual({});
    expect(read({ year: ['2026', 'x', '2026'], goalId: [GOAL_ID, GOAL_ID.toUpperCase()] })).toEqual(
      { year: [2026], goalId: [GOAL_ID] },
    );
  });

  it('keeps as many values as the API takes', () => {
    const ids = Array.from(
      { length: 120 },
      (_, i) => `0193c000-0000-7000-8000-${`${i}`.padStart(12, '0')}`,
    );
    expect(read({ goalId: ids }).goalId).toEqual(ids.slice(0, 100));
  });

  it('reads the page, 1 unless it is a whole number from 1 on', () => {
    const page = (value?: string) => readPage(convertToParamMap(value ? { page: value } : {}));
    expect(page('7')).toBe(7);
    for (const broken of [undefined, '0', '-2', '1.5', 'x', '99999999999', '1000001']) {
      expect(page(broken)).toBe(1);
    }
  });

  it('writes the filters as the API names them, without empty ones', () => {
    expect(filterParams({ year: [2026], goalId: [], type: 'in' })).toEqual({
      year: [2026],
      type: 'in',
    });
  });
});

describe('fitFilter()', () => {
  const known = {
    years: [2026, 2025],
    accounts: [accountInfo(), accountInfo({ id: 'second' })],
    goals: [goalInfo(), goalInfo({ id: 'g2', accountId: 'second' })],
  };

  it('keeps what the household has', () => {
    const filter = { year: [2025], month: [3], goalId: [GOAL_ID], type: 'in' as const };
    expect(fitFilter(filter, known)).toEqual(filter);
  });

  it('drops a year without bookings, and accounts and goals the user cannot see', () => {
    expect(
      fitFilter({ year: [2019, 2026], accountId: [OTHER], goalId: [OTHER, GOAL_ID] }, known),
    ).toEqual({ year: [2026], goalId: [GOAL_ID] });
  });

  it('drops a goal that is not on one of the chosen accounts', () => {
    expect(fitFilter({ accountId: ['second'], goalId: [GOAL_ID, 'g2'] }, known)).toEqual({
      accountId: ['second'],
      goalId: ['g2'],
    });
  });

  it('drops the accounts for a member who cannot see them, and keeps the goals', () => {
    const goals = [goalInfo({ accountId: null })];
    expect(
      fitFilter(
        { accountId: [SAVINGS_ID], goalId: [GOAL_ID] },
        { ...known, accounts: null, goals },
      ),
    ).toEqual({ goalId: [GOAL_ID] });
  });
});
