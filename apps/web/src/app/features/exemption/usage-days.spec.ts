import { usageDays } from './usage-days';

describe('usageDays()', () => {
  it('goes up to today in Germany while the tax year runs', () => {
    // Already 16 June in Berlin.
    const now = new Date('2026-06-15T22:30:00.000Z');
    expect(usageDays(2026, now)).toEqual({ min: '2026-01-01', max: '2026-06-16' });
  });

  it('is the whole year once it has ended', () => {
    const now = new Date('2026-06-15T10:00:00.000Z');
    expect(usageDays(2025, now)).toEqual({ min: '2025-01-01', max: '2025-12-31' });
  });

  it('has no day before the year has started in Germany', () => {
    expect(usageDays(2027, new Date('2026-12-31T22:59:00.000Z'))).toBeNull();
    const started = usageDays(2027, new Date('2026-12-31T23:00:00.000Z'));
    expect(started).toEqual({ min: '2027-01-01', max: '2027-01-01' });
  });
});
