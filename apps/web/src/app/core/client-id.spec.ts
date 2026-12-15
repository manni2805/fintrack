import { clientId } from './client-id';

describe('clientId (UUID v7, ADR 0017)', () => {
  const now = new Date('2026-12-15T10:00:00.123Z');

  it('starts with the time in milliseconds and marks version 7 and the RFC variant', () => {
    const id = clientId(now);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(parseInt(id.replace('-', '').slice(0, 12), 16)).toBe(now.getTime());
  });

  it('keeps leading zeros of the time', () => {
    expect(clientId(new Date(1)).startsWith('00000000-0001-7')).toBe(true);
  });

  it('is different every time, also within one millisecond', () => {
    expect(new Set(Array.from({ length: 1000 }, () => clientId(now))).size).toBe(1000);
  });
});
