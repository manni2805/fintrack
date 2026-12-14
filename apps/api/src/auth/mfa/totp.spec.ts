import { describe, expect, it } from 'vitest';
import { acceptedStep, hotp, newTotpSecret, otpauthUri, stepAt, totp } from './totp.js';

/** The shared secret of the RFC test vectors: ASCII "12345678901234567890" (20 bytes). */
const RFC_SECRET = Buffer.from('12345678901234567890', 'ascii');
const at = (seconds: number) => new Date(seconds * 1000);

describe('hotp (RFC 4226, appendix D)', () => {
  it.each([
    [0, '755224'],
    [1, '287082'],
    [2, '359152'],
    [3, '969429'],
    [4, '338314'],
    [5, '254676'],
    [6, '287922'],
    [7, '162583'],
    [8, '399871'],
    [9, '520489'],
  ])('counter %i gives %s', (counter, code) => {
    expect(hotp(RFC_SECRET, counter)).toBe(code);
  });
});

describe('totp (RFC 6238, appendix B, SHA-1)', () => {
  // The appendix lists 8 digits; 6 digits are the last six of them (RFC 4226, 5.3).
  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ])('at %i seconds', (seconds, eightDigits) => {
    expect(totp(RFC_SECRET, at(seconds))).toBe(eightDigits.slice(-6));
  });

  it('counts steps of 30 seconds', () => {
    expect([0, 29, 30, 59, 60].map((seconds) => stepAt(at(seconds)))).toEqual([0, 0, 1, 1, 2]);
  });
});

describe('acceptedStep', () => {
  const now = at(1111111111);
  const step = stepAt(now);
  const code = (offset: number) => hotp(RFC_SECRET, step + offset);

  it('accepts the current step and one before and after it', () => {
    expect(acceptedStep(RFC_SECRET, code(0), now, null)).toBe(step);
    expect(acceptedStep(RFC_SECRET, code(-1), now, null)).toBe(step - 1);
    expect(acceptedStep(RFC_SECRET, code(1), now, null)).toBe(step + 1);
  });

  it('refuses two steps before and after', () => {
    expect(acceptedStep(RFC_SECRET, code(-2), now, null)).toBeNull();
    expect(acceptedStep(RFC_SECRET, code(2), now, null)).toBeNull();
  });

  it('refuses the last accepted step and older ones', () => {
    expect(acceptedStep(RFC_SECRET, code(0), now, step)).toBeNull();
    expect(acceptedStep(RFC_SECRET, code(-1), now, step)).toBeNull();
    expect(acceptedStep(RFC_SECRET, code(1), now, step)).toBe(step + 1);
  });

  it('refuses a code of another secret and anything that is not six digits', () => {
    expect(acceptedStep(Buffer.alloc(20, 1), code(0), now, null)).toBeNull();
    for (const wrong of ['', '12345', '1234567', 'abcdef', ` ${code(0)}`, '１２３４５６']) {
      expect(acceptedStep(RFC_SECRET, wrong, now, null)).toBeNull();
    }
  });
});

describe('enrolment data', () => {
  it('makes a new secret of 160 bits each time', () => {
    expect(newTotpSecret()).toHaveLength(20);
    expect(newTotpSecret().equals(newTotpSecret())).toBe(false);
  });

  it('builds the otpauth URI authenticator apps read', () => {
    expect(otpauthUri(RFC_SECRET, 'erika+konto@example.org')).toBe(
      'otpauth://totp/FinTrack:erika%2Bkonto%40example.org' +
        '?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=FinTrack&algorithm=SHA1&digits=6&period=30',
    );
  });
});
