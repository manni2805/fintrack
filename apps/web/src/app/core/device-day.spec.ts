import { deviceDay } from './device-day';

describe('deviceDay', () => {
  it('is the day of the device from its first to its last minute', () => {
    expect(deviceDay(new Date(2026, 11, 15, 0, 0))).toBe('2026-12-15');
    expect(deviceDay(new Date(2026, 11, 15, 23, 59))).toBe('2026-12-15');
  });

  it('counts days back across months, years and the change of the clocks', () => {
    expect(deviceDay(new Date(2027, 0, 1, 12), 2)).toBe('2026-12-30');
    expect(deviceDay(new Date(2028, 2, 1, 12), 1)).toBe('2028-02-29');
    expect(deviceDay(new Date(2026, 2, 30, 0, 30), 1)).toBe('2026-03-29');
  });
});
