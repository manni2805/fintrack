import type { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource, type EntityManager } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SecondFactorService } from '../../src/auth/mfa/second-factor.service.js';
import { totp } from '../../src/auth/mfa/totp.js';
import type { AppConfig, DatabaseConfig } from '../../src/config/app-config.js';
import {
  type SeededUser,
  TestClock,
  captureLogs,
  createTestApp,
  createTestDatabase,
  seedUser,
  testConfig,
} from './support.js';
import { secretBytes } from './mfa-support.js';

const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;
const WRONG = { ok: false, reason: 'wrong_code' };

describe('stored second factor (ADR 0024)', () => {
  let database: DatabaseConfig;
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let factors: SecondFactorService;
  const clock = new TestClock(new Date('2026-12-14T09:00:00.000Z'));
  let userCounter = 0;

  beforeAll(async () => {
    database = await createTestDatabase();
    app = await createTestApp(testConfig(database), [], { clock });
    dataSource = app.get(DataSource);
    factors = app.get(SecondFactorService);
  });

  afterAll(async () => {
    await app.close();
  });

  const newUser = () => seedUser(app, { email: `factor-${++userCounter}@example.org` });

  const begin = async (user: SeededUser) => {
    const started = await dataSource.transaction((m) => factors.beginEnrolment(user, m));
    if (started === null) throw new Error('already enrolled');
    return secretBytes(started.secret);
  };

  const confirm = (user: SeededUser, code: string) =>
    dataSource.transaction((m) => factors.confirmEnrolment(user.id, code, m));

  const enrol = async (user: SeededUser) => {
    const secret = await begin(user);
    const result = await confirm(user, totp(secret, clock.now()));
    if (!result.ok) throw new Error(result.reason);
    // The code of the enrolment is used; the next one starts 30 seconds later.
    clock.advance(30 * SECOND);
    return { secret, recoveryCodes: result.recoveryCodes };
  };

  const verify = (user: SeededUser, code: string, service = factors) =>
    dataSource.transaction((m: EntityManager) => service.verify(user.id, code, m));

  const storedRow = async (user: SeededUser) =>
    (
      (await dataSource.query('SELECT * FROM user_totp WHERE user_id = $1', [user.id])) as Record<
        string,
        unknown
      >[]
    )[0];

  it('counts only once the first code was right', async () => {
    const user = await newUser();
    expect(await factors.status(user.id)).toBeNull();
    const secret = await begin(user);
    expect(secret).toHaveLength(20);
    expect(await factors.status(user.id)).toBeNull();
    expect(await verify(user, totp(secret, clock.now()))).toEqual(WRONG);
    expect(await confirm(user, '000000')).toEqual(WRONG);
    const result = await confirm(user, totp(secret, clock.now()));
    expect(result).toMatchObject({ ok: true });
    expect(await factors.status(user.id)).toEqual({
      enabledAt: clock.now(),
      recoveryCodesLeft: 10,
    });
  });

  it('is never overwritten by a new enrolment', async () => {
    const user = await newUser();
    const { secret } = await enrol(user);
    expect(await dataSource.transaction((m) => factors.beginEnrolment(user, m))).toBeNull();
    expect(await confirm(user, totp(secret, clock.now()))).toEqual({
      ok: false,
      reason: 'expired',
    });
    expect(await verify(user, totp(secret, clock.now()))).toEqual({ ok: true, method: 'totp' });
  });

  it('stores neither the secret nor a recovery code in plain text', async () => {
    const user = await newUser();
    const { secret, recoveryCodes } = await enrol(user);
    const row = await storedRow(user);
    expect((row!['secret'] as Buffer).includes(secret)).toBe(false);
    const codes = (await dataSource.query(
      'SELECT code_hash, used_at FROM user_recovery_code WHERE user_id = $1',
      [user.id],
    )) as { code_hash: Buffer; used_at: Date | null }[];
    expect(codes).toHaveLength(10);
    const stored = codes.map((code) => code.code_hash.toString('latin1')).join('');
    expect(recoveryCodes.some((code) => stored.includes(code.replaceAll('-', '')))).toBe(false);
  });

  it('accepts a code once, also the code of the enrolment', async () => {
    const user = await newUser();
    const secret = await begin(user);
    const first = totp(secret, clock.now());
    await confirm(user, first);
    expect(await verify(user, first)).toEqual(WRONG);
    clock.advance(30 * SECOND);
    const code = totp(secret, clock.now());
    const typed = `${code.slice(0, 3)} ${code.slice(3)}`;
    expect(await verify(user, typed)).toEqual({ ok: true, method: 'totp' });
    expect(await verify(user, code)).toEqual(WRONG);
  });

  it.each(['-', '\u2013'])('accepts a code typed with the dash "%s"', async (dash) => {
    const user = await newUser();
    const { secret } = await enrol(user);
    clock.advance(30 * SECOND);
    const code = totp(secret, clock.now());
    const typed = `${code.slice(0, 3)}${dash}${code.slice(3)}`;
    expect(await verify(user, typed)).toEqual({ ok: true, method: 'totp' });
  });

  it('lets exactly one of several simultaneous requests use a code', async () => {
    const user = await newUser();
    const { secret, recoveryCodes } = await enrol(user);
    for (const code of [totp(secret, clock.now()), recoveryCodes[0]!]) {
      const results = await Promise.all(Array.from({ length: 5 }, () => verify(user, code)));
      expect(results.filter((result) => result.ok)).toHaveLength(1);
    }
  });

  it('accepts each recovery code once, however it is typed', async () => {
    const user = await newUser();
    const { recoveryCodes } = await enrol(user);
    const typed = recoveryCodes[3]!.toLowerCase().replaceAll('-', ' ');
    expect(await verify(user, typed)).toEqual({
      ok: true,
      method: 'recoveryCode',
      recoveryCodesLeft: 9,
    });
    expect(await verify(user, recoveryCodes[3]!)).toEqual(WRONG);
    expect(await factors.status(user.id)).toMatchObject({ recoveryCodesLeft: 9 });
  });

  it("never accepts another user's codes", async () => {
    const [user, other] = [await newUser(), await newUser()];
    await enrol(user);
    const { secret, recoveryCodes } = await enrol(other);
    expect(await verify(user, totp(secret, clock.now()))).toEqual(WRONG);
    expect(await verify(user, recoveryCodes[0]!)).toEqual(WRONG);
    expect(await verify(other, recoveryCodes[0]!)).toMatchObject({ ok: true });
  });

  it('drops an unconfirmed enrolment after one hour', async () => {
    const user = await newUser();
    const secret = await begin(user);
    clock.advance(HOUR);
    expect(await confirm(user, totp(secret, clock.now()))).toEqual({
      ok: false,
      reason: 'expired',
    });
    expect(await factors.deleteUnconfirmed()).toBe(1);
    expect(await storedRow(user)).toBeUndefined();
  });

  it('keeps a confirmed factor in the clean-up', async () => {
    const user = await newUser();
    const { secret } = await enrol(user);
    clock.advance(2 * HOUR);
    expect(await factors.deleteUnconfirmed()).toBe(0);
    expect(await verify(user, totp(secret, clock.now()))).toMatchObject({ ok: true });
  });

  describe('when the pepper changes', () => {
    const open = async <T>(
      pepper: AppConfig['pepper'],
      use: (service: SecondFactorService) => Promise<T>,
    ) => {
      const rotated = await createTestApp(testConfig(database, { pepper }), [], { clock });
      try {
        return await use(rotated.get(SecondFactorService));
      } finally {
        await rotated.close();
      }
    };
    const previous = { id: 1, value: testConfig({} as DatabaseConfig).pepper.value };
    const current = { id: 2, value: 'integration-test-new-pepper-0123456789' };

    it('a successful use encrypts the secret with the new pepper', async () => {
      const user = await newUser();
      const { secret } = await enrol(user);
      await open({ ...current, previous }, async (service) => {
        expect(await verify(user, '000000', service)).toEqual(WRONG);
        expect(await storedRow(user)).toMatchObject({ secret_pepper_id: 1 });
        expect(await verify(user, totp(secret, clock.now()), service)).toMatchObject({ ok: true });
        expect(await storedRow(user)).toMatchObject({ secret_pepper_id: 2 });
      });
      clock.advance(30 * SECOND);
      await open({ ...current, previous: null }, async (service) => {
        expect(await verify(user, totp(secret, clock.now()), service)).toMatchObject({ ok: true });
      });
    });

    it('an unreadable secret is a wrong code, logged without the user, and recovery codes work', async () => {
      const user = await newUser();
      const { secret, recoveryCodes } = await enrol(user);
      await open({ ...current, previous: null }, async (service) => {
        const logs = await captureLogs(async () => {
          expect(await verify(user, totp(secret, clock.now()), service)).toEqual({
            ok: false,
            reason: 'unreadable_secret',
          });
        });
        expect(logs).toContain('cannot be decrypted');
        expect(logs).not.toContain(user.id);
        expect(logs).not.toContain(user.email);
        expect(await verify(user, recoveryCodes[0]!, service)).toMatchObject({ ok: true });
      });
    });
  });

  it('goes with the user', async () => {
    const user = await newUser();
    await enrol(user);
    await dataSource.query('DELETE FROM app_user WHERE id = $1', [user.id]);
    expect(await storedRow(user)).toBeUndefined();
    expect(
      await dataSource.query('SELECT id FROM user_recovery_code WHERE user_id = $1', [user.id]),
    ).toEqual([]);
  });
});
