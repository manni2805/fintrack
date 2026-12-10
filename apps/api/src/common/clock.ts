/** The current time. Injected, so tests can move it forward (session expiry, rate-limit windows). */
export interface Clock {
  now(): Date;
}

export const CLOCK = Symbol('CLOCK');

export const systemClock: Clock = { now: () => new Date() };
