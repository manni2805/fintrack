import { describe, expect, it } from 'vitest';
import { lacksSecondFactor, nextSignInStep } from './next-sign-in-step.js';

describe('nextSignInStep (ADR 0024)', () => {
  it('asks a user with a second factor for a code', () => {
    expect(nextSignInStep('password', { hasFactor: true }, 'optional')).toBe('mfaRequired');
    expect(nextSignInStep('password', { hasFactor: true }, 'required')).toBe('mfaRequired');
  });

  it('signs in a user without one, unless it is required', () => {
    expect(nextSignInStep('password', { hasFactor: false }, 'optional')).toBe('signedIn');
    expect(nextSignInStep('password', { hasFactor: false }, 'required')).toBe(
      'mfaEnrolmentRequired',
    );
  });
});

describe('lacksSecondFactor (ADR 0024)', () => {
  const password = { authMethod: 'password', mfaVerifiedAt: null } as const;

  it('is true only for a password session without a checked factor while it is required', () => {
    expect(lacksSecondFactor(password, 'required')).toBe(true);
    expect(lacksSecondFactor(password, 'optional')).toBe(false);
    expect(lacksSecondFactor({ ...password, mfaVerifiedAt: new Date() }, 'required')).toBe(false);
  });

  it('is false for a pre-session', () => {
    expect(lacksSecondFactor({ authMethod: null, mfaVerifiedAt: null }, 'required')).toBe(false);
  });
});
