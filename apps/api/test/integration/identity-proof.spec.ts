import { CURRENT_PASSWORD_INCORRECT, ErrorCode, MFA_CODE_INVALID } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { App } from 'supertest/types.js';
import { DataSource, type EntityManager } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type ConfirmProof,
  IdentityProof,
  type ProofFailure,
} from '../../src/auth/proof/identity-proof.service.js';
import type { SignedInSession } from '../../src/auth/session/auth.guard.js';
import { type Authenticator, enrolAuthenticator } from './mfa-support.js';
import {
  type SeededUser,
  TestClock,
  createTestApp,
  createTestDatabase,
  seedUser,
  signIn,
  testConfig,
} from './support.js';

const WRONG = 'not the current password';

/**
 * What every sensitive action has in common (ADR 0030), with an action that changes the name of the
 * user. The deletion of an account (`account-deletion.spec.ts`) tests the same through the API.
 */
describe('proving that a request comes from the signed-in user', () => {
  const clock = new TestClock(new Date('2026-12-22T09:00:00.000Z'));
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let user: SeededUser;
  let session: SignedInSession;
  let failures: ProofFailure[];
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    counter += 1;
    clock.advance(15 * 60 * 1000);
    failures = [];
    user = await seedUser(app, { email: `proof-${counter}@example.org`, name: 'before' });
    await signIn(app.getHttpServer() as App, user, `198.51.100.${counter}`);
    const [row] = (await dataSource.query(
      'SELECT id, user_id AS "userId" FROM user_session WHERE user_id = $1',
      [user.id],
    )) as SignedInSession[];
    session = row!;
  });

  afterAll(async () => {
    await app.close();
  });

  const rename = (confirm: ConfirmProof, change?: (manager: EntityManager) => Promise<unknown>) =>
    dataSource.transaction(async (manager) => {
      await change?.(manager);
      const refused = await confirm(manager);
      if (refused === null) {
        await manager.query(`UPDATE app_user SET name = 'after' WHERE id = $1`, [user.id]);
      }
      return refused;
    });
  const prove = (
    proof: { currentPassword: string; code?: string },
    action: (confirm: ConfirmProof) => ReturnType<ConfirmProof> = rename,
  ) =>
    app.get(IdentityProof).require(
      {
        proof,
        session,
        ip: `198.51.100.${counter}`,
        recordFailure: async (reason) => {
          failures.push(reason);
        },
      },
      action,
    );
  const name = async () => {
    const [row] = (await dataSource.query('SELECT name FROM app_user WHERE id = $1', [
      user.id,
    ])) as { name: string }[];
    return row?.name;
  };
  const refusal = (field: string, code: string) => ({
    code: ErrorCode.VALIDATION_FAILED,
    errors: { [field]: { code, params: {} } },
  });

  it('runs the action with the right password', async () => {
    await prove({ currentPassword: user.password });
    expect(await name()).toBe('after');
    expect(failures).toEqual([]);
  });

  it('reports a wrong password without starting the action', async () => {
    let started = false;
    const attempt = prove({ currentPassword: WRONG }, async () => {
      started = true;
      return null;
    });
    await expect(attempt).rejects.toMatchObject(
      refusal('currentPassword', CURRENT_PASSWORD_INCORRECT),
    );
    expect(started).toBe(false);
    expect(failures).toEqual(['wrong_password']);
  });

  it('refuses the action if the session ended or the password changed meanwhile', async () => {
    const ended = prove({ currentPassword: user.password }, (confirm) =>
      rename(confirm, (manager) =>
        manager.query('DELETE FROM user_session WHERE id = $1', [session.id]),
      ),
    );
    await expect(ended).rejects.toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    const changed = prove({ currentPassword: user.password }, (confirm) =>
      rename(confirm, (manager) =>
        manager.query(
          `UPDATE app_user SET password_changed_at = password_changed_at + interval '1 second'
            WHERE id = $1`,
          [user.id],
        ),
      ),
    );
    await expect(changed).rejects.toMatchObject(
      refusal('currentPassword', CURRENT_PASSWORD_INCORRECT),
    );
    expect(await name()).toBe('before');
  });

  it('fails if an action never asks for the confirmation', async () => {
    await expect(prove({ currentPassword: user.password }, async () => null)).rejects.toThrow(
      'without confirming the proof',
    );
  });

  describe('with a second factor', () => {
    let authenticator: Authenticator;

    beforeEach(async () => {
      authenticator = await enrolAuthenticator(app, clock, user);
    });

    it('asks for a missing code first and counts nothing', async () => {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        await expect(prove({ currentPassword: WRONG })).rejects.toMatchObject(
          refusal('code', 'IS_STRING'),
        );
      }
      expect(failures).toEqual([]);
      await prove({ currentPassword: user.password, code: authenticator.code() });
      expect(await name()).toBe('after');
    });

    it('records a wrong code after the action was refused', async () => {
      await expect(
        prove({ currentPassword: user.password, code: authenticator.wrongCode() }),
      ).rejects.toMatchObject(refusal('code', MFA_CODE_INVALID));
      expect(failures).toEqual(['wrong_code']);
      expect(await name()).toBe('before');
    });

    it('uses up a code only if the action goes through', async () => {
      const proof = { currentPassword: user.password, code: authenticator.code() };
      const failing = prove(proof, (confirm) =>
        dataSource.transaction(async (manager) => {
          await confirm(manager);
          throw new Error('the action failed');
        }),
      );
      await expect(failing).rejects.toThrow('the action failed');
      await prove(proof);
      await expect(prove(proof)).rejects.toMatchObject(refusal('code', MFA_CODE_INVALID));
    });
  });
});
