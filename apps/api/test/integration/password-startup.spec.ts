import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CommonPasswordList } from '../../src/auth/password/common-passwords.js';
import { PasswordStartupCheck } from '../../src/auth/password/password-startup-check.js';
import { captureLogs, createTestApp, createTestDatabase, testConfig } from './support.js';

const PREVIOUS = 'integration-test-previous-pepper-0123456789';

describe('password start-up check (ADR 0012)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const config = testConfig(await createTestDatabase(), {
      pepper: {
        id: 2,
        value: 'integration-test-pepper-0123456789abcdef',
        previous: { id: 1, value: PREVIOUS },
      },
    });
    app = await createTestApp(config, [], { commonPasswords: CommonPasswordList.fromText('') });
  });

  afterAll(async () => {
    await app.close();
  });

  const records = (logs: string) =>
    logs
      .trim()
      .split('\n')
      .filter((line) => line.startsWith('{'))
      .map((line) => JSON.parse(line) as { level: string; message: string; params?: unknown });

  it('logs how many users have a hash of an unknown pepper, without naming them', async () => {
    const insert = (email: string, pepperId: number) =>
      app.get(DataSource).query(
        `INSERT INTO app_user (id, name, email, password_hash, password_pepper_id, password_changed_at)
           VALUES ($1, 'Test', $2, 'hash', $3, now())`,
        [randomUUID(), email, pepperId],
      );
    await insert('current@example.org', 2);
    await insert('previous@example.org', 1);
    await insert('lost-one@example.org', 7);
    await insert('lost-two@example.org', 9);

    const logs = await captureLogs(() => app.get(PasswordStartupCheck).run());

    expect(records(logs)).toContainEqual(
      expect.objectContaining({ level: 'warn', params: { users: 2 } }),
    );
    expect(logs).not.toContain('lost-');
  });

  it('warns when the list of common passwords is empty', async () => {
    const logs = await captureLogs(() => app.get(PasswordStartupCheck).run());
    expect(records(logs).map((record) => record.message)).toContain(
      'The list of common passwords is empty: new passwords are checked for their length only',
    );
  });
});
