import { parseOptions } from '@node-rs/argon2';
import { describe, expect, it, vi } from 'vitest';
import type { PepperConfig } from '../../config/app-config.js';
import { ARGON2_PARAMS, type Argon2Params, PasswordHasher } from './password-hasher.js';

/** Cheap parameters keep the unit tests fast; one test checks the production parameters. */
const FAST: Argon2Params = { memoryCost: 1024, timeCost: 1, parallelism: 1, outputLen: 32 };
const PEPPER_1 = 'unit-test-pepper-one-0123456789abcdef';
const PEPPER_2 = 'unit-test-pepper-two-0123456789abcdef';
const PASSWORD = 'correct horse battery staple';

const pepper = (id: number, value: string, previous: PepperConfig['previous'] = null) => ({
  id,
  value,
  previous,
});

describe('PasswordHasher', () => {
  it('hashes with Argon2id, the configured parameters and a 16-byte salt', async () => {
    const hasher = new PasswordHasher(pepper(1, PEPPER_1), FAST);
    const { hash, pepperId } = await hasher.hash(PASSWORD);
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=1024,t=1,p=1\$/);
    expect(parseOptions(hash)).toMatchObject({ saltLen: 16, outputLen: 32 });
    expect(pepperId).toBe(1);
  });

  it('uses a new salt for every hash', async () => {
    const hasher = new PasswordHasher(pepper(1, PEPPER_1), FAST);
    const first = await hasher.hash(PASSWORD);
    const second = await hasher.hash(PASSWORD);
    expect(first.hash).not.toBe(second.hash);
    expect(first.hash.split('$')[4]).not.toBe(second.hash.split('$')[4]);
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const hasher = new PasswordHasher(pepper(1, PEPPER_1), FAST);
    const stored = await hasher.hash(PASSWORD);
    expect(await hasher.verify(stored, PASSWORD)).toEqual({ valid: true, needsRehash: false });
    expect(await hasher.verify(stored, `${PASSWORD}!`)).toEqual({
      valid: false,
      needsRehash: false,
    });
  });

  it('mixes the pepper in: the same hash does not verify with another pepper', async () => {
    const stored = await new PasswordHasher(pepper(1, PEPPER_1), FAST).hash(PASSWORD);
    const other = new PasswordHasher(pepper(1, PEPPER_2), FAST);
    expect((await other.verify(stored, PASSWORD)).valid).toBe(false);
  });

  it('never puts the pepper into the encoded hash', async () => {
    const { hash } = await new PasswordHasher(pepper(1, PEPPER_1), FAST).hash(PASSWORD);
    expect(hash).not.toContain(PEPPER_1);
    expect(hash).not.toContain(Buffer.from(PEPPER_1).toString('base64').replace(/=+$/, ''));
  });

  it('verifies a hash of the previous pepper during a rotation and asks for a rehash', async () => {
    const stored = await new PasswordHasher(pepper(1, PEPPER_1), FAST).hash(PASSWORD);
    const rotated = new PasswordHasher(pepper(2, PEPPER_2, { id: 1, value: PEPPER_1 }), FAST);
    expect(await rotated.verify(stored, PASSWORD)).toEqual({ valid: true, needsRehash: true });
    const rehashed = await rotated.hash(PASSWORD);
    expect(rehashed.pepperId).toBe(2);
    expect(await rotated.verify(rehashed, PASSWORD)).toEqual({ valid: true, needsRehash: false });
  });

  it('rejects a hash whose pepper id is neither current nor previous', async () => {
    const stored = await new PasswordHasher(pepper(1, PEPPER_1), FAST).hash(PASSWORD);
    const later = new PasswordHasher(pepper(3, PEPPER_2), FAST);
    expect(await later.verify(stored, PASSWORD)).toEqual({
      valid: false,
      needsRehash: false,
      unknownPepper: true,
    });
  });

  it('asks for a rehash when the parameters are outdated', async () => {
    const stored = await new PasswordHasher(pepper(1, PEPPER_1), FAST).hash(PASSWORD);
    const stronger = new PasswordHasher(pepper(1, PEPPER_1), { ...FAST, memoryCost: 2048 });
    expect(await stronger.verify(stored, PASSWORD)).toEqual({ valid: true, needsRehash: true });
    expect(stronger.needsRehash(stored)).toBe(true);
    expect(stronger.needsRehash(await stronger.hash(PASSWORD))).toBe(false);
  });

  it('normalises to NFC, so composed and decomposed input verify alike', async () => {
    const hasher = new PasswordHasher(pepper(1, PEPPER_1), FAST);
    const stored = await hasher.hash('Café au lait 1234');
    expect((await hasher.verify(stored, 'Café au lait 1234')).valid).toBe(true);
  });

  it('answers a dummy verification with false, at the cost of a real one', async () => {
    const hasher = new PasswordHasher(pepper(1, PEPPER_1), FAST);
    expect(await hasher.verifyDummy(PASSWORD)).toBe(false);
  });

  it('treats an account without a password like a wrong password, at the cost of a real check', async () => {
    const hasher = new PasswordHasher(pepper(1, PEPPER_1), FAST);
    const dummy = vi.spyOn(hasher, 'verifyDummy');
    expect(await hasher.verify(null, PASSWORD)).toEqual({
      valid: false,
      needsRehash: false,
      noPassword: true,
    });
    expect(dummy).toHaveBeenCalledWith(PASSWORD);
  });

  it('rejects a malformed stored hash instead of throwing', async () => {
    const hasher = new PasswordHasher(pepper(1, PEPPER_1), FAST);
    expect(await hasher.verify({ hash: 'not-a-hash', pepperId: 1 }, PASSWORD)).toEqual({
      valid: false,
      needsRehash: false,
    });
  });

  it('uses at least the OWASP minimum in production', async () => {
    expect(ARGON2_PARAMS.memoryCost).toBeGreaterThanOrEqual(19 * 1024);
    expect(ARGON2_PARAMS.timeCost).toBeGreaterThanOrEqual(2);
    expect(ARGON2_PARAMS.parallelism).toBe(1);
    const { hash } = await new PasswordHasher(pepper(1, PEPPER_1)).hash(PASSWORD);
    expect(parseOptions(hash)).toMatchObject({
      memoryCost: ARGON2_PARAMS.memoryCost,
      timeCost: ARGON2_PARAMS.timeCost,
      parallelism: ARGON2_PARAMS.parallelism,
    });
  });
});
