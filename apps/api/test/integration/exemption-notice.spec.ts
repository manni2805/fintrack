import type { NotificationParams, NotificationTarget } from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ExemptionTestApp } from './exemption-support.js';

const NOW = new Date('2026-12-14T09:00:00.000Z');

/** “Tax exemption 80% used” (`exemption80`, ADR 0026, ADR 0027 point 7). */
describe('exemption80 notifications', () => {
  const t = new ExemptionTestApp();
  let yearId: string;
  let orderId: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    t.clock.set(NOW);
    await t.dataSource.query('DELETE FROM notification');
    await t.dataSource.query('DELETE FROM user_preferences');
    await t.clearExemption();
    await t.dataSource.query('DELETE FROM person WHERE user_id IS NULL');
    yearId = await t.createYear();
    orderId = await t.createOrder(yearId, { bankKey: 'ing', amountCents: 50_000 });
  });

  const use = async (amountCents: number, order = orderId, usageDate = '2026-06-30') => {
    t.clock.advance(1);
    const response = await t
      .send('manager', 'post', `/exemption-orders/${order}/usages`)
      .send({ id: t.newId(), amountCents, usageDate });
    expect(response.status).toBe(201);
    return response.body.id as string;
  };
  const usageCall = async (
    method: 'patch' | 'delete' | 'post',
    path: string,
    status: number,
    body?: object,
  ) => {
    t.clock.advance(1);
    const response = await t.send('manager', method, path).send(body);
    expect(response.status).toBe(status);
  };
  const notices = async () =>
    (await t.dataSource.query(
      `SELECT user_id, household_id, subject_id, about_date::text, params, target
         FROM notification WHERE kind = 'exemption80' ORDER BY id`,
    )) as {
      user_id: string;
      household_id: string;
      subject_id: string;
      about_date: string;
      params: NotificationParams;
      target: NotificationTarget;
    }[];

  it('tells the managing user once when a usage takes the order to 80 %', async () => {
    await use(39_999);
    expect(await notices()).toEqual([]);
    await use(1);
    expect(await notices()).toEqual([
      {
        user_id: t.users.manager.id,
        household_id: t.hid(),
        subject_id: expect.any(String),
        about_date: '2026-12-14',
        params: { taxYear: 2026, bankKey: 'ing', personNames: ['Alex Muster'], percent: 80 },
        target: { orderId },
      },
    ]);
    // Above 80 % a further usage tells nothing.
    await use(5_000);
    expect(await notices()).toHaveLength(1);
    const inbox = await t.send('manager', 'get', '/notifications');
    expect(inbox.body.items).toEqual([
      expect.objectContaining({
        kind: 'exemption80',
        householdId: t.hid(),
        params: { taxYear: 2026, bankKey: 'ing', personNames: ['Alex Muster'], percent: 80 },
        target: { orderId },
      }),
    ]);
  });

  it('names an own bank, both persons of a couple and the percent rounded down', async () => {
    const sam = await t.seedPerson(t.hid(), { name: 'Sam' });
    const couple = await t.createYear('manager', [t.ownPersons.manager, sam], 2025);
    const order = await t.createOrder(couple, {
      bankKey: null,
      bankName: 'Sparda',
      amountCents: 30_000,
    });
    await use(29_999, order, '2025-06-30');
    const [notice] = await notices();
    expect(notice!.params).toEqual({
      taxYear: 2025,
      bankName: 'Sparda',
      personNames: expect.arrayContaining(['Alex Muster', 'Sam']),
      percent: 99,
    });
    expect(notice!.params.personNames).toHaveLength(2);
    expect(notice!.target).toEqual({ orderId: order });
  });

  it('tells nothing while the setting is off', async () => {
    const off = await t
      .send('manager', 'patch', '/me/preferences')
      .send({ notifications: { exemption80: false } });
    expect(off.status).toBe(200);
    await use(50_000);
    expect(await notices()).toEqual([]);
  });

  it('tells again after the order dropped below 80 % and reached it again', async () => {
    const big = await use(40_000);
    await usageCall('delete', `/exemption-usages/${big}`, 204);
    await use(30_000);
    expect(await notices()).toHaveLength(1);
    await usageCall('post', `/exemption-usages/${big}/restore`, 409);
    await use(10_000);
    const both = await notices();
    expect(both).toHaveLength(2);
    expect(both[0]!.subject_id).not.toBe(both[1]!.subject_id);
    expect(both.map(({ about_date }) => about_date)).toEqual(['2026-12-14', '2026-12-14']);
  });

  it('tells when an edit or a restore takes the order to 80 %', async () => {
    const usage = await use(10_000);
    await usageCall('patch', `/exemption-usages/${usage}`, 200, { amountCents: 45_000 });
    expect((await notices()).map(({ params }) => params.percent)).toEqual([90]);
    await usageCall('delete', `/exemption-usages/${usage}`, 204);
    await usageCall('post', `/exemption-usages/${usage}/restore`, 200);
    expect((await notices()).map(({ params }) => params.percent)).toEqual([90, 90]);
    // An edit that stays above tells nothing.
    await usageCall('patch', `/exemption-usages/${usage}`, 200, { amountCents: 46_000 });
    expect(await notices()).toHaveLength(2);
  });

  it('tells when a lower order amount takes it to 80 %, and forgets it with the order', async () => {
    const usage = await use(30_000);
    await usageCall('patch', `/exemption-orders/${orderId}`, 200, { amountCents: 37_501 });
    expect(await notices()).toEqual([]);
    await usageCall('patch', `/exemption-orders/${orderId}`, 200, { amountCents: 30_000 });
    expect((await notices()).map(({ params }) => params.percent)).toEqual([100]);
    // Only the amount counts: a new bank of a used order tells nothing.
    await usageCall('patch', `/exemption-orders/${orderId}`, 200, { bankKey: 'dkb' });
    expect(await notices()).toHaveLength(1);
    await usageCall('delete', `/exemption-usages/${usage}`, 204);
    await usageCall('delete', `/exemption-orders/${orderId}`, 204);
    expect(await notices()).toEqual([]);
  });
});
