import { afterAll, beforeAll } from 'vitest';

/** Runs the tests of the surrounding block with another time zone of the process. */
export function inTimeZone(timeZone: string): void {
  const before = process.env['TZ'];
  beforeAll(() => {
    process.env['TZ'] = timeZone;
  });
  afterAll(() => {
    if (before === undefined) delete process.env['TZ'];
    else process.env['TZ'] = before;
  });
}
