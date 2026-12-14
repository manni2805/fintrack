import { describe, expect, it } from 'vitest';
import { nextSignInStep } from './next-sign-in-step.js';

describe('nextSignInStep (ADR 0024)', () => {
  it('asks a user with a second factor for a code', () => {
    expect(nextSignInStep('password', { hasFactor: true })).toBe('mfaRequired');
  });

  it('signs in a user without one', () => {
    expect(nextSignInStep('password', { hasFactor: false })).toBe('signedIn');
  });
});
