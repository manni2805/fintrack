import { describe, expect, it } from 'vitest';
import {
  ABSOLUTE_LIFETIME_MS,
  IDLE_LIFETIME_MS,
  PRE_SESSION_LIFETIME_MS,
  TOUCH_INTERVAL_MS,
  isExpired,
  newSessionTimes,
  touchedTimes,
} from './session-lifetime.js';

const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date('2026-12-08T12:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);

describe('session lifetime (ADR 0012)', () => {
  it('is 14 days idle, 30 days absolute, 2 hours for a pre-session, touched once a minute', () => {
    expect([IDLE_LIFETIME_MS, ABSOLUTE_LIFETIME_MS]).toEqual([14 * DAY, 30 * DAY]);
    expect(PRE_SESSION_LIFETIME_MS).toBe(2 * 60 * 60 * 1000);
    expect(TOUCH_INTERVAL_MS).toBe(60_000);
  });

  it('starts a user session with both deadlines', () => {
    expect(newSessionTimes(T0, 'signedIn')).toEqual({
      createdAt: T0,
      lastSeenAt: T0,
      idleExpiresAt: at(14 * DAY),
      absoluteExpiresAt: at(30 * DAY),
    });
  });

  it('gives a pre-session 2 hours, without extension', () => {
    const times = newSessionTimes(T0, 'anonymous');
    expect(times.idleExpiresAt).toEqual(at(2 * 60 * 60 * 1000));
    expect(times.absoluteExpiresAt).toEqual(at(2 * 60 * 60 * 1000));
    expect(touchedTimes(times, at(90 * 60 * 1000), false)?.idleExpiresAt).toEqual(
      at(2 * 60 * 60 * 1000),
    );
  });

  it('gives a pending sign-in 10 minutes, without extension', () => {
    const times = newSessionTimes(T0, 'pending');
    expect([times.idleExpiresAt, times.absoluteExpiresAt]).toEqual([at(600_000), at(600_000)]);
    expect(touchedTimes(times, at(590_000), false)?.idleExpiresAt).toEqual(at(600_000));
  });

  it('expires at the idle or the absolute deadline, whichever comes first', () => {
    const times = newSessionTimes(T0, 'signedIn');
    expect(isExpired(times, at(14 * DAY - 1))).toBe(false);
    expect(isExpired(times, at(14 * DAY))).toBe(true);
    expect(isExpired({ ...times, idleExpiresAt: at(40 * DAY) }, at(30 * DAY))).toBe(true);
  });

  it('touches at most once a minute and moves the idle deadline, never past the absolute one', () => {
    const times = newSessionTimes(T0, 'signedIn');
    expect(touchedTimes(times, at(59_999), true)).toBeNull();
    expect(touchedTimes(times, at(60_000), true)).toEqual({
      lastSeenAt: at(60_000),
      idleExpiresAt: at(60_000 + 14 * DAY),
    });
    expect(touchedTimes(times, at(20 * DAY), true)?.idleExpiresAt).toEqual(at(30 * DAY));
  });
});
