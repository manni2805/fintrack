import { describe, expect, it } from 'vitest';
import { base32 } from './base32.js';

describe('base32', () => {
  // RFC 4648, section 10, without the padding: authenticator apps do not want it.
  it.each([
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ])('encodes %j', (text, encoded) => {
    expect(base32(Buffer.from(text))).toBe(encoded);
  });

  it('encodes 160 bits as 32 characters', () => {
    expect(base32(Buffer.alloc(20, 0xff))).toBe('7'.repeat(32));
  });
});
