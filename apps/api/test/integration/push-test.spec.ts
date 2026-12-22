import { ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NotificationsTestApp } from './notification-support.js';
import { PushTestApp } from './push-app-support.js';
import { SAME_ORIGIN, captureLogs, cookieHeader } from './support.js';

const PATH = '/notifications/test';

/** POST /api/notifications/test (S19, ADR 0031). */
describe('the test notification', () => {
  const t = new PushTestApp();
  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(() => t.reset());

  const send = async () => {
    const response = await t.send('viewer', 'post', PATH);
    return [response.status, response.body as unknown];
  };

  it('goes to the own devices only, in the own language, and is not listed in the app', async () => {
    await t.dataSource.query(
      `UPDATE user_preferences SET language_code = 'de' WHERE user_id = $1`,
      [t.users.viewer.id],
    );
    const [own, other] = [await t.device('viewer'), await t.device('editor')];
    expect(await send()).toEqual([200, { devices: 1, accepted: 1 }]);
    expect(t.texts(own)).toEqual(['Test-Mitteilung | Mitteilungen kommen auf diesem Gerät an.']);
    expect(t.messages(own)[0]?.notification.data).toMatchObject({
      id: null,
      path: '/settings/notifications',
    });
    expect(t.texts(other)).toEqual([]);
    expect(await t.storedNotifications()).toEqual([]);
  });

  it('says so when there is no device', async () => {
    await t.device('editor');
    expect(await send()).toEqual([200, { devices: 0, accepted: 0 }]);
    expect(t.service.received).toEqual([]);
  });

  it('says so when the push service does not take it, and forgets a device that is gone', async () => {
    const device = await t.device('viewer');
    t.service.answerOf.set(device.endpoint, { status: 403 });
    const logs = await captureLogs(async () => {
      expect(await send()).toEqual([200, { devices: 1, accepted: 0 }]);
    });
    expect(logs).toContain('HTTP_403');
    expect(logs).not.toContain(device.endpoint);
    t.service.answerOf.set(device.endpoint, { status: 410 });
    expect(await send()).toEqual([200, { devices: 1, accepted: 0 }]);
    expect(await send()).toEqual([200, { devices: 0, accepted: 0 }]);
  });

  it('is limited per account', async () => {
    for (let n = 0; n < 5; n += 1) expect((await send())[0]).toBe(200);
    expect(await send()).toEqual([429, expect.objectContaining({ code: ErrorCode.RATE_LIMITED })]);
    await t.send('editor', 'post', PATH).expect(200);
  });

  it('needs a session and the CSRF token', async () => {
    const call = () => request(t.server).post(`/api${PATH}`).set(SAME_ORIGIN);
    expect((await call()).status).toBe(401);
    const forged = await call().set('Cookie', cookieHeader(t.sessionOf('viewer').token));
    expect([forged.status, forged.body.code]).toEqual([403, ErrorCode.CSRF_INVALID]);
  });
});

describe('the test notification without VAPID keys', () => {
  const t = new NotificationsTestApp();
  beforeAll(() => t.start());
  afterAll(() => t.stop());

  it('answers 409', async () => {
    const response = await t.send('viewer', 'post', PATH);
    expect([response.status, response.body.code]).toEqual([409, ErrorCode.PUSH_DISABLED]);
  });
});
