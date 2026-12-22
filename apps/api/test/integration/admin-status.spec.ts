import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { GatewayCheck } from '../../src/admin/status/container-gateways.js';
import type { DatabaseConfig } from '../../src/config/app-config.js';
import { describeAdminAccess } from './admin-access-tests.js';
import { AdminTestApp } from './admin-support.js';
import { withSession } from './support.js';

const PATH = '/api/admin/status';
const CLIENT = '203.0.113.7';

/** Made up, and each begins with four characters that nothing else in an answer has. */
const SECRETS = {
  databaseUser: 'Quitte-db-user',
  databasePassword: 'Zwiebel-db-password',
  databaseName: 'Fenchel-db-name',
  pepper: 'Wirsing-pepper-0123456789abcdef-0123',
  previousPepper: 'Mangold-pepper-0123456789abcdef-0123',
  smtpUser: 'Pastinake-smtp-user@example.org',
  smtpPassword: 'Kohlrabi-smtp-password',
};

/** A database whose name, user and password can be recognised in an answer. */
async function tellingDatabase(): Promise<DatabaseConfig> {
  const server = inject('postgres');
  const postgres = new DataSource({
    type: 'postgres',
    host: server.host,
    port: server.port,
    username: server.user,
    password: server.password,
    database: 'postgres',
  });
  await postgres.initialize();
  try {
    await postgres.query(
      `CREATE ROLE "${SECRETS.databaseUser}" LOGIN PASSWORD '${SECRETS.databasePassword}'`,
    );
    await postgres.query(
      `CREATE DATABASE "${SECRETS.databaseName}" OWNER "${SECRETS.databaseUser}"`,
    );
  } finally {
    await postgres.destroy();
  }
  return {
    host: server.host,
    port: server.port,
    name: SECRETS.databaseName,
    user: SECRETS.databaseUser,
    password: SECRETS.databasePassword,
  };
}

/** Whether FinTrack is set up correctly (S34, ADR 0030). */
describe('the status of the administration', () => {
  const t = new AdminTestApp();

  beforeAll(async () => {
    await t.start({
      database: await tellingDatabase(),
      pepper: {
        id: 2,
        value: SECRETS.pepper,
        previous: { id: 1, value: SECRETS.previousPepper },
      },
      smtp: {
        host: 'smtp.example.org',
        port: 465,
        tlsMode: 'implicit',
        user: SECRETS.smtpUser,
        password: SECRETS.smtpPassword,
        from: 'FinTrack <fintrack@example.org>',
      },
    });
  });
  afterAll(() => t.app.close());
  afterEach(() => vi.restoreAllMocks());

  const read = (ip = CLIENT) => request(t.server).get(PATH).set(withSession(t.session, ip));

  it('has exactly what the page shows', async () => {
    const response = await read();
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({
      localMfa: 'optional',
      mail: { server: 'smtp.example.org:465', sender: 'fintrack@example.org' },
      appUrl: 'https://fintrack.test',
      clientAddress: CLIENT,
      clientAddressIsGateway: false,
      databaseSizeBytes: expect.any(Number),
      // The run at the start of the API.
      lastRatesRunAt: '2026-12-22T09:00:00.000Z',
    });
    const { databaseSizeBytes } = response.body as { databaseSizeBytes: number };
    expect(Number.isSafeInteger(databaseSizeBytes)).toBe(true);
    expect(databaseSizeBytes).toBeGreaterThan(1_000_000);
  });

  it('has no secret, not even its beginning', async () => {
    const text = (await read()).text.toLowerCase();
    for (const [name, secret] of Object.entries(SECRETS)) {
      expect(text, name).not.toContain(secret.slice(0, 4).toLowerCase());
    }
    expect(text).not.toContain(inject('postgres').host.toLowerCase());
  });

  it('says when every request comes from the gateway of the container', async () => {
    vi.spyOn(t.app.get(GatewayCheck), 'read').mockImplementation((path) =>
      Promise.resolve(
        path === '/proc/net/route'
          ? 'Iface\tDestination\tGateway\neth1\t00000000\t01505B0A\t0003\t0\t0\t0\t00000000\t0\t0\t0\n'
          : '',
      ),
    );
    expect((await read('10.91.80.1')).body).toMatchObject({
      clientAddress: '10.91.80.1',
      clientAddressIsGateway: true,
    });
    expect((await read()).body).toMatchObject({ clientAddressIsGateway: false });
  });

  it('has no time before the savings rates ran for the first time', async () => {
    await t.dataSource.query('DELETE FROM job_run');
    expect((await read()).body).toMatchObject({ lastRatesRunAt: null });
  });

  describeAdminAccess(t, 'read it', () => ({ method: 'get', path: PATH }));
});

describe('the status without mail', () => {
  const t = new AdminTestApp();
  beforeAll(() => t.start());
  afterAll(() => t.app.close());

  it('says so', async () => {
    const response = await t.call({ method: 'get', path: PATH });
    expect(response.body).toMatchObject({ mail: null });
  });
});
