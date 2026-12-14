import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { PepperConfig } from '../../config/app-config.js';
import { newTotpSecret } from './totp.js';
import { TotpSecretCipher } from './totp-secret-cipher.js';

const PEPPER_1 = 'unit-test-pepper-one-0123456789abcdef';
const PEPPER_2 = 'unit-test-pepper-two-0123456789abcdef';
const pepper = (id: number, value: string, previous: PepperConfig['previous'] = null) => ({
  id,
  value,
  previous,
});

describe('TotpSecretCipher (ADR 0024)', () => {
  const cipher = new TotpSecretCipher(pepper(1, PEPPER_1));
  const userId = randomUUID();
  const secret = newTotpSecret();

  it('decrypts what it encrypted and names the pepper', () => {
    const stored = cipher.encrypt(secret, userId, 'factor');
    expect(stored.pepperId).toBe(1);
    expect(cipher.decrypt(stored, userId, 'factor')).toEqual({ secret, needsReencryption: false });
  });

  it('stores 48 bytes: nonce, ciphertext and tag, never the secret itself', () => {
    const { ciphertext } = cipher.encrypt(secret, userId, 'factor');
    expect(ciphertext).toHaveLength(48);
    expect(ciphertext.includes(secret)).toBe(false);
  });

  it('uses a new nonce each time', () => {
    const [a, b] = [1, 2].map(() => cipher.encrypt(secret, userId, 'factor').ciphertext);
    expect(a!.subarray(0, 12).equals(b!.subarray(0, 12))).toBe(false);
    expect(a!.equals(b!)).toBe(false);
  });

  it('is bound to the user and to the purpose', () => {
    const stored = cipher.encrypt(secret, userId, 'factor');
    expect(cipher.decrypt(stored, randomUUID(), 'factor')).toBeNull();
    expect(cipher.decrypt(stored, userId, 'replacement')).toBeNull();
  });

  it('notices every changed byte', () => {
    const { ciphertext, pepperId } = cipher.encrypt(secret, userId, 'factor');
    for (let index = 0; index < ciphertext.length; index += 1) {
      const changed = Buffer.from(ciphertext);
      changed.writeUInt8(changed.readUInt8(index) ^ 1, index);
      expect(cipher.decrypt({ ciphertext: changed, pepperId }, userId, 'factor')).toBeNull();
    }
  });

  it('refuses a shortened value instead of throwing', () => {
    const { ciphertext, pepperId } = cipher.encrypt(secret, userId, 'factor');
    for (const length of [0, 11, 12, 28, 47]) {
      const short = { ciphertext: ciphertext.subarray(0, length), pepperId };
      expect(cipher.decrypt(short, userId, 'factor')).toBeNull();
    }
  });

  it('reads a value of the previous pepper during a rotation and asks for a new encryption', () => {
    const stored = cipher.encrypt(secret, userId, 'factor');
    const rotated = new TotpSecretCipher(pepper(2, PEPPER_2, { id: 1, value: PEPPER_1 }));
    expect(rotated.decrypt(stored, userId, 'factor')).toEqual({ secret, needsReencryption: true });
    expect(rotated.encrypt(secret, userId, 'factor').pepperId).toBe(2);
  });

  it('cannot read a value of an unknown pepper, or of the same id with another value', () => {
    const stored = cipher.encrypt(secret, userId, 'factor');
    expect(new TotpSecretCipher(pepper(3, PEPPER_2)).decrypt(stored, userId, 'factor')).toBeNull();
    expect(new TotpSecretCipher(pepper(1, PEPPER_2)).decrypt(stored, userId, 'factor')).toBeNull();
  });
});
