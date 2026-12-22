import type { AdminOverview } from '@fintrack/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GatewayCheck } from '../../src/admin/status/container-gateways.js';
import { describeAdminAccess } from './admin-access-tests.js';
import { AdminTestApp } from './admin-support.js';
import { mailpitSmtp } from './mailpit.js';
import { createAppInvitation, setDeactivated } from './support.js';

const PATH = '/api/admin/overview';
const DAY = 24 * 60 * 60 * 1000;

/** The numbers of the start page of the administration (S30, ADR 0030). */
describe('the overview of the administration', () => {
  const t = new AdminTestApp();

  beforeAll(() => t.start());
  afterAll(() => t.app.close());
  afterEach(() => vi.restoreAllMocks());

  const read = async () => {
    const response = await t.call({ method: 'get', path: PATH });
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    return response.body as AdminOverview;
  };

  it('has the numbers and nothing else', async () => {
    expect(await read()).toEqual({
      users: { total: 1, deactivated: 0 },
      registrationMode: 'invite',
      openInvitations: 0,
      notes: { clientAddress: false, mailDisabled: true },
    });
  });

  it('counts every account, and the deactivated ones of them', async () => {
    await t.newUser();
    await setDeactivated(t.dataSource, (await t.newUser()).id);
    expect((await read()).users).toEqual({ total: 3, deactivated: 1 });
  });

  it('counts the open invitations in every mode', async () => {
    const [expired, , , used, withdrawn] = [
      await createAppInvitation(t.app),
      await createAppInvitation(t.app),
      await createAppInvitation(t.app, 'invited@example.test'),
      await createAppInvitation(t.app),
      await createAppInvitation(t.app),
    ];
    const set = (column: string, value: Date, id: string) =>
      t.dataSource.query(`UPDATE app_invitation SET ${column} = $1 WHERE id = $2`, [value, id]);
    await t.dataSource.query('UPDATE app_invitation SET created_at = $1 WHERE id = $2', [
      new Date(t.clock.now().getTime() - 8 * DAY),
      expired.id,
    ]);
    await set('expires_at', t.clock.now(), expired.id);
    await set('accepted_at', t.clock.now(), used.id);
    await set('revoked_at', t.clock.now(), withdrawn.id);
    for (const mode of ['open', 'closed', 'invite']) {
      await t.dataSource.query('UPDATE instance_settings SET registration_mode = $1', [mode]);
      expect(await read()).toMatchObject({ registrationMode: mode, openInvitations: 2 });
    }
  });

  it('has a note if every request comes from the gateway of the container', async () => {
    const check = vi.spyOn(t.app.get(GatewayCheck), 'isGateway').mockResolvedValue(true);
    expect((await read()).notes).toEqual({ clientAddress: true, mailDisabled: true });
    expect(check).toHaveBeenCalledWith(expect.stringMatching(/127\.0\.0\.1$/));
  });

  describeAdminAccess(t, 'read it', () => ({ method: 'get', path: PATH }));
});

describe('the overview with mail', () => {
  const t = new AdminTestApp();
  beforeAll(() => t.start({ smtp: mailpitSmtp() }));
  afterAll(() => t.app.close());

  it('has no note about it', async () => {
    const response = await t.call({ method: 'get', path: PATH });
    expect(response.body).toMatchObject({ notes: { mailDisabled: false } });
  });
});
