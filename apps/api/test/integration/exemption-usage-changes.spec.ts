import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DeletedCleanup } from '../../src/bookings/deleted-cleanup.js';
import { ExemptionTestApp, type ExemptionUser } from './exemption-support.js';
import { seedAccount } from './support.js';

const NOW = new Date('2026-12-14T09:00:00.000Z');
const MINUTE = 60_000;

/** Editing, deleting and restoring usages of an exemption order (B14). */
describe('exemption usage changes', () => {
  const t = new ExemptionTestApp();
  let yearId: string;
  let orderId: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    t.clock.set(NOW);
    await t.clearExemption();
    yearId = await t.createYear();
    orderId = await t.createOrder(yearId, { amountCents: 50_000 });
  });

  const create = async (values: object = {}, user: ExemptionUser = 'manager', order = orderId) => {
    t.clock.advance(1);
    const response = await t
      .send(user, 'post', `/exemption-orders/${order}/usages`)
      .send({ id: t.newId(), amountCents: 1_000, usageDate: '2026-03-31', ...values });
    expect(response.status).toBe(201);
    return response.body.id as string;
  };
  const update = (id: string, values: object, user: ExemptionUser = 'manager') =>
    t.send(user, 'patch', `/exemption-usages/${id}`).send(values);
  const remove = (id: string, user: ExemptionUser = 'manager') =>
    t.send(user, 'delete', `/exemption-usages/${id}`);
  const restore = (id: string, user: ExemptionUser = 'manager') =>
    t.send(user, 'post', `/exemption-usages/${id}/restore`);
  const expectProblem = (response: Response, status: number, code: string) => {
    expect([response.status, response.body.code]).toEqual([status, code]);
  };
  const fieldCodes = (response: Response) =>
    Object.fromEntries(
      Object.entries(response.body.errors as Record<string, { code: string }>).map(
        ([field, error]) => [field, error.code],
      ),
    );
  const stored = async (id: string) =>
    (
      (await t.dataSource.query(
        `SELECT amount_cents::int AS amount_cents, usage_date::text, note, account_id,
                deleted_at IS NOT NULL AS deleted
           FROM exemption_usage WHERE id = $1`,
        [id],
      )) as Record<string, unknown>[]
    )[0];

  describe('PATCH /api/exemption-usages/:id', () => {
    it('changes only the fields sent', async () => {
      const accountId = await seedAccount(t.app, t.hid());
      const id = await create({ note: 'Zinsen', accountId });
      const amount = await update(id, { amountCents: 2_500 });
      expect(amount.status).toBe(200);
      expect(amount.body).toMatchObject({
        id,
        orderId,
        amountCents: 2_500,
        usageDate: '2026-03-31',
        note: 'Zinsen',
        accountId,
      });
      const rest = await update(id, { usageDate: '2026-06-30', note: ' Zinsen Q2 ' });
      expect(rest.body).toMatchObject({ usageDate: '2026-06-30', note: 'Zinsen Q2', accountId });
      const cleared = await update(id, { note: null, accountId: null });
      expect(cleared.body).toMatchObject({ note: null, accountId: null });
      expect(await stored(id)).toEqual({
        amount_cents: 2_500,
        usage_date: '2026-06-30',
        note: null,
        account_id: null,
        deleted: false,
      });
    });

    it('keeps the usages within the order, counting the usage itself only once', async () => {
      const id = await create({ amountCents: 20_000 });
      await create({ amountCents: 20_000 });
      expect((await update(id, { amountCents: 30_000 })).status).toBe(200);
      const over = await update(id, { amountCents: 30_001 });
      expectProblem(over, 422, ErrorCode.EXEMPTION_ORDER_EXCEEDED);
      expect(over.body.params).toEqual({ orderCents: 50_000, usedCents: 20_000 });
      expect(await stored(id)).toMatchObject({ amount_cents: 30_000 });
    });

    it.each<[string, object, Record<string, string>]>([
      [
        'a day of another tax year',
        { usageDate: '2027-01-01' },
        { usageDate: 'USAGE_DATE_OUTSIDE_TAX_YEAR' },
      ],
      ['a day after today', { usageDate: '2026-12-15' }, { usageDate: 'DATE_IN_FUTURE' }],
      ['an amount of 0', { amountCents: 0 }, { amountCents: 'MIN' }],
      ['an amount of null', { amountCents: null }, { amountCents: 'IS_INT' }],
      ['a date of null', { usageDate: null }, { usageDate: 'IS_DATE_STRING' }],
      ['a note of two lines', { note: 'a\nb' }, { note: 'MATCHES' }],
      ['an unknown account', { accountId: randomUUID() }, { accountId: 'ACCOUNT_UNKNOWN' }],
      ['another order', { orderId: randomUUID() }, { orderId: 'UNKNOWN_FIELD' }],
    ])('refuses %s', async (_, values, errors) => {
      const id = await create();
      const response = await update(id, values);
      expect(response.status).toBe(400);
      expect(fieldCodes(response)).toEqual(errors);
      expect(await stored(id)).toMatchObject({ amount_cents: 1_000, usage_date: '2026-03-31' });
    });

    it('refuses an account of another household', async () => {
      const id = await create();
      const accountId = await seedAccount(t.app, t.sharedHouseholdId);
      expect(fieldCodes(await update(id, { accountId }))).toEqual({ accountId: 'ACCOUNT_UNKNOWN' });
    });
  });

  describe('DELETE and POST …/restore', () => {
    it('deletes a usage, which no longer counts, and restores it within the undo window', async () => {
      const id = await create({ amountCents: 50_000 });
      expect((await remove(id)).status).toBe(204);
      expect(await stored(id)).toMatchObject({ deleted: true });
      expectProblem(await t.send('manager', 'get', `/exemption-usages/${id}`), 404, 'NOT_FOUND');
      expectProblem(await update(id, { amountCents: 1 }), 404, ErrorCode.NOT_FOUND);
      expectProblem(await remove(id), 404, ErrorCode.NOT_FOUND);
      const list = await t.send('manager', 'get', `/exemption-years/${yearId}/usages`);
      expect(list.body).toMatchObject({ total: 0, sumCents: 0 });

      t.clock.advance(10 * MINUTE);
      const restored = await restore(id);
      expect(restored.status).toBe(200);
      expect(restored.body).toMatchObject({ id, amountCents: 50_000 });
      expect(await stored(id)).toMatchObject({ deleted: false });
      // A usage that is not deleted is answered as it is.
      expect((await restore(id)).status).toBe(200);
    });

    it('restores only within 10 minutes', async () => {
      const id = await create();
      await remove(id);
      t.clock.advance(10 * MINUTE + 1);
      const late = await restore(id);
      expectProblem(late, 409, ErrorCode.RESTORE_WINDOW_ENDED);
      expect(late.body.params).toEqual({ minutes: 10 });
      expect(await stored(id)).toMatchObject({ deleted: true });
    });

    it('refuses a restore that no longer fits the order', async () => {
      const id = await create({ amountCents: 30_000 });
      await remove(id);
      await create({ amountCents: 20_001 });
      expectProblem(await restore(id), 409, ErrorCode.RESTORE_NOT_POSSIBLE);
      expect(await stored(id)).toMatchObject({ deleted: true });
    });

    it('purges a deleted usage after a day; restoring it then answers 404', async () => {
      const id = await create();
      await remove(id);
      t.clock.advance(24 * 60 * MINUTE + 1);
      await t.app.get(DeletedCleanup).run();
      expect(await stored(id)).toBeUndefined();
      expectProblem(await restore(id), 404, ErrorCode.NOT_FOUND);
    });
  });

  it('answers 401 without a session', async () => {
    const id = await create();
    for (const [method, path] of [
      ['patch', ''],
      ['delete', ''],
      ['post', '/restore'],
    ] as const) {
      expectProblem(
        await t.anonymous(method, `/exemption-usages/${id}${path}`),
        401,
        ErrorCode.UNAUTHENTICATED,
      );
    }
  });

  it('answers 404 for a usage of another household and changes nothing', async () => {
    const own = await create();
    const strangerOrder = await t.createOrder(await t.createYear('stranger'), {}, 'stranger');
    const foreign = await create({}, 'stranger', strangerOrder);
    const deletedForeign = await create({}, 'stranger', strangerOrder);
    await remove(deletedForeign, 'stranger');
    for (const [user, id] of [
      ['manager', foreign],
      ['member', own],
      ['stranger', own],
      ['manager', randomUUID()],
    ] as const) {
      expectProblem(await update(id, { amountCents: 2 }, user), 404, ErrorCode.NOT_FOUND);
      expectProblem(await remove(id, user), 404, ErrorCode.NOT_FOUND);
      expectProblem(await restore(id, user), 404, ErrorCode.NOT_FOUND);
    }
    expectProblem(await restore(deletedForeign), 404, ErrorCode.NOT_FOUND);
    expect(await stored(own)).toMatchObject({ amount_cents: 1_000, deleted: false });
    expect(await stored(foreign)).toMatchObject({ amount_cents: 1_000, deleted: false });
    expect(await stored(deletedForeign)).toMatchObject({ deleted: true });
  });
});
