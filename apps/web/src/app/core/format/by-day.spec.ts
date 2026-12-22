import { byDay } from './by-day';

const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).toISOString();

describe('byDay', () => {
  it('groups by the local day and keeps the order', () => {
    const items = [at(22, 0, 1), at(21, 23, 59), at(21, 0, 0), at(3, 12)];
    expect(byDay(items, (moment) => moment)).toEqual([
      { day: '2026-12-22', items: [items[0]] },
      { day: '2026-12-21', items: [items[1], items[2]] },
      { day: '2026-12-03', items: [items[3]] },
    ]);
  });

  it('has no day without entries', () => {
    expect(byDay([], () => at(1, 1))).toEqual([]);
  });
});
