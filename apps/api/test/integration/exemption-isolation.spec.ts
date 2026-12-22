import { ErrorCode } from '@fintrack/shared';
import type { Response } from 'supertest';
import type { QueryRunner } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ExemptionOrdersService } from '../../src/exemption/exemption-orders.service.js';
import { ExemptionUsagesService } from '../../src/exemption/exemption-usages.service.js';
import { ExemptionYearsService } from '../../src/exemption/exemption-years.service.js';
import { RecordAccess } from '../../src/households/access/record-access.js';
import { ExemptionTestApp, type ExemptionUser, type Method } from './exemption-support.js';
import { type RowLock, whileLocked } from './locks.js';
import { controllerRoutes } from './routes.js';
import { seedAccount, seedHousehold } from './support.js';

/** What every case can refer to: one shared holder with a year, an order and usages. */
interface Fixture {
  person: string;
  holder: string;
  year: string;
  order: string;
  usage: string;
  deletedUsage: string;
}

interface RouteCase {
  route: string;
  /** `hid` is the household of the path, for the routes that have one. */
  path: (f: Fixture, hid: string) => string;
  /** A body the managing user could send, so a 404 is about the access and not the values. */
  body?: (f: Fixture, newId: string) => object;
}

/** Reads that a share opens. A list answers what is visible, a single record 404 without a share. */
const SHARED_READS: (RouteCase & { list?: true })[] = [
  {
    route: 'GET /api/households/:hid/exemption-holders',
    path: (_, hid) => `/households/${hid}/exemption-holders`,
    list: true,
  },
  {
    route: 'GET /api/households/:hid/exemption-years',
    path: (_, hid) => `/households/${hid}/exemption-years`,
    list: true,
  },
  { route: 'GET /api/exemption-years/:id', path: (f) => `/exemption-years/${f.year}` },
  {
    route: 'GET /api/exemption-years/:id/usages',
    path: (f) => `/exemption-years/${f.year}/usages`,
  },
  { route: 'GET /api/exemption-orders/:id', path: (f) => `/exemption-orders/${f.order}` },
  { route: 'GET /api/exemption-usages/:id', path: (f) => `/exemption-usages/${f.usage}` },
];

/** Reads that stay with the managing user, whatever is shared. */
const MANAGER_READS: RouteCase[] = [
  { route: 'GET /api/households/:hid/persons', path: (_, hid) => `/households/${hid}/persons` },
  {
    route: 'GET /api/households/:hid/exemption-banks',
    path: (_, hid) => `/households/${hid}/exemption-banks`,
  },
  {
    route: 'GET /api/exemption-holders/:id/shares',
    path: (f) => `/exemption-holders/${f.holder}/shares`,
  },
];

const WRITES: RouteCase[] = [
  {
    route: 'POST /api/households/:hid/persons',
    path: (_, hid) => `/households/${hid}/persons`,
    body: (_, id) => ({ id, name: 'Neu' }),
  },
  {
    route: 'PATCH /api/persons/:id',
    path: (f) => `/persons/${f.person}`,
    body: () => ({ name: 'Anders' }),
  },
  { route: 'DELETE /api/persons/:id', path: (f) => `/persons/${f.person}` },
  {
    route: 'POST /api/households/:hid/exemption-years',
    path: (_, hid) => `/households/${hid}/exemption-years`,
    body: (f, id) => ({ id, taxYear: 2025, personIds: [f.person] }),
  },
  {
    route: 'PATCH /api/exemption-years/:id',
    path: (f) => `/exemption-years/${f.year}`,
    body: (f) => ({ personIds: [f.person] }),
  },
  { route: 'DELETE /api/exemption-years/:id', path: (f) => `/exemption-years/${f.year}` },
  {
    route: 'POST /api/exemption-years/:id/rollover',
    path: (f) => `/exemption-years/${f.year}/rollover`,
  },
  {
    route: 'POST /api/exemption-years/:id/orders',
    path: (f) => `/exemption-years/${f.year}/orders`,
    body: (_, id) => ({ id, bankKey: 'dkb', amountCents: 100 }),
  },
  {
    route: 'PATCH /api/exemption-orders/:id',
    path: (f) => `/exemption-orders/${f.order}`,
    body: () => ({ amountCents: 60_000 }),
  },
  { route: 'DELETE /api/exemption-orders/:id', path: (f) => `/exemption-orders/${f.order}` },
  {
    route: 'POST /api/exemption-orders/:id/usages',
    path: (f) => `/exemption-orders/${f.order}/usages`,
    body: (_, id) => ({ id, amountCents: 100, usageDate: '2026-03-31' }),
  },
  {
    route: 'PATCH /api/exemption-usages/:id',
    path: (f) => `/exemption-usages/${f.usage}`,
    body: () => ({ note: 'anders' }),
  },
  { route: 'DELETE /api/exemption-usages/:id', path: (f) => `/exemption-usages/${f.usage}` },
  {
    route: 'POST /api/exemption-usages/:id/restore',
    path: (f) => `/exemption-usages/${f.deletedUsage}/restore`,
  },
  {
    route: 'PUT /api/exemption-holders/:id/shares/:hid',
    path: (f, hid) => `/exemption-holders/${f.holder}/shares/${hid}`,
  },
  {
    route: 'DELETE /api/exemption-holders/:id/shares/:hid',
    path: (f, hid) => `/exemption-holders/${f.holder}/shares/${hid}`,
  },
];

/** Reference data, the same for every signed-in user. */
const NO_HOUSEHOLD_DATA = ['GET /api/exemption-allowances'];

const TABLES = [
  'person',
  'exemption_holder',
  'exemption_year',
  'exemption_order',
  'exemption_usage',
];

/**
 * Stops a read through a share between its access check, which does not read the holders, and its
 * data: the next query looks up which holders are shared.
 */
const HOLDERS_LOCK: RowLock = ['LOCK TABLE exemption_holder IN ACCESS EXCLUSIVE MODE', []];

/**
 * Every route of the tax exemption against another household (ADR 0011, exception; api.md, “Required
 * cross-household tests”). This is the one place where data crosses the border of a household and
 * the database cannot stop it, so a new route without a case here fails.
 */
describe('isolation of the tax exemption', () => {
  const t = new ExemptionTestApp();
  let f: Fixture;
  let accountId: string;
  /** A second shared household of the manager, with the stranger. */
  let other: string;

  beforeAll(async () => {
    await t.start();
    accountId = await seedAccount(t.app, t.hid());
    other = await seedHousehold(t.app, {
      members: [{ userId: t.users.manager.id, role: 'admin' }, { userId: t.users.stranger.id }],
    });
  });
  afterAll(() => t.stop());

  beforeEach(async () => {
    const person = await t.seedPerson(t.hid(), { name: 'Kim' });
    const year = await t.createYear('manager', [person, t.ownPersons.manager]);
    const order = await t.createOrder(year);
    const [usage, deletedUsage] = [await createUsage(order), await createUsage(order)];
    expect((await t.send('manager', 'delete', `/exemption-usages/${deletedUsage}`)).status).toBe(
      204,
    );
    f = { person, holder: await t.holderOf(year), year, order, usage, deletedUsage };
  });
  afterEach(async () => {
    await t.dataSource.query('UPDATE household SET share_exemption = true');
    await setMember('member');
    await t.clearExemption();
    await t.dataSource.query('DELETE FROM person WHERE id = $1', [f.person]);
  });

  const createUsage = async (order: string) => {
    t.clock.advance(1);
    const response = await t.send('manager', 'post', `/exemption-orders/${order}/usages`).send({
      id: t.newId(),
      amountCents: 1_000,
      usageDate: '2026-03-31',
      note: 'Zinsen',
      accountId,
    });
    expect(response.status).toBe(201);
    return response.body.id as string;
  };
  /** The role of the member in the shared household; `null` ends the membership. */
  const setMember = async (role: 'admin' | 'member' | null) => {
    const key = [t.sharedHouseholdId, t.users.member.id];
    await t.dataSource.query(
      'DELETE FROM household_member WHERE household_id = $1 AND user_id = $2',
      key,
    );
    if (role !== null) {
      await t.dataSource.query(
        'INSERT INTO household_member (household_id, user_id, role, can_edit) VALUES ($1, $2, $3, true)',
        [...key, role],
      );
    }
  };
  const send = (user: ExemptionUser, one: RouteCase, hid = t.sharedHouseholdId) => {
    const method = one.route.split(' ')[0]!.toLowerCase() as Method;
    return t.send(user, method, one.path(f, hid)).send(one.body?.(f, t.newId()));
  };
  const expectNotFound = (response: Response) =>
    expect([response.status, response.body.code]).toEqual([404, ErrorCode.NOT_FOUND]);
  /** What a read without a share answers: an empty list, or 404. */
  const expectNothing = (response: Response, list: true | undefined) =>
    list ? expect([response.status, response.body]).toEqual([200, []]) : expectNotFound(response);
  /** Moves the year from the couple to a holder who is not shared, and changes what it shows. */
  const moveYear = async (writer: QueryRunner) => {
    const single = t.newId();
    await writer.query(
      `INSERT INTO exemption_holder (id, household_id, person_id, created_at)
       VALUES ($1, $2, $3, now())`,
      [single, t.hid(), f.person],
    );
    await writer.query('UPDATE exemption_year SET holder_id = $2 WHERE id = $1', [f.year, single]);
    await writer.query(
      'DELETE FROM exemption_year_person WHERE exemption_year_id = $1 AND person_id <> $2',
      [f.year, f.person],
    );
    await writer.query(`UPDATE person SET display_name = 'Geheim' WHERE id = $1`, [f.person]);
    await writer.query('UPDATE exemption_order SET amount_cents = 90000 WHERE id = $1', [f.order]);
    await writer.query(
      `UPDATE exemption_usage SET amount_cents = 2000, note = 'Geheim' WHERE id = $1`,
      [f.usage],
    );
  };
  const everything = async () =>
    JSON.stringify([
      await Promise.all(TABLES.map((table) => t.rows(table, t.hid()))),
      await Promise.all(TABLES.map((table) => t.rows(table, t.sharedHouseholdId))),
      await t.storedShares(),
    ]);

  it('has a case for every route', () => {
    const routes = controllerRoutes(t.app)
      .map(({ name }) => name)
      .filter((name) => /exemption|persons/.test(name));
    const cases = [...SHARED_READS, ...MANAGER_READS, ...WRITES].map(({ route }) => route);
    expect([...cases, ...NO_HOUSEHOLD_DATA].sort()).toEqual(routes.sort());
  });

  describe.each(SHARED_READS)('$route', (one) => {
    it('answers a member while it is shared and switched on, also an admin', async () => {
      await t.share(f.holder);
      for (const role of ['member', 'admin'] as const) {
        await setMember(role);
        const response = await send('member', one);
        expect(response.status).toBe(200);
        expect(response.text).toContain(t.hid());
        expect(response.text).not.toContain(accountId);
        expect(response.text).not.toContain(t.users.manager.id);
        expect(response.text).not.toContain(t.users.manager.email);
      }
    });

    it('shows nothing without a share, or with a share into another household', async () => {
      expectNothing(await send('member', one), one.list);
      await t.share(f.holder, other);
      expectNothing(await send('member', one), one.list);
      // The other household is not the reader's: 404 for its lists too.
      expectNotFound(await send('member', one, other));
    });

    it('answers 404 while the switch is off, for admins too', async () => {
      await t.share(f.holder);
      await t.dataSource.query('UPDATE household SET share_exemption = false WHERE id = $1', [
        t.sharedHouseholdId,
      ]);
      expectNotFound(await send('member', one));
      await setMember('admin');
      expectNotFound(await send('member', one));
    });

    it('answers 404 to a user in no household it is shared into', async () => {
      await t.share(f.holder);
      expectNotFound(await send('stranger', one));
      expectNotFound(await send('stranger', one, t.hid()));
    });

    it('ends with the share and with the membership, from one read to the next', async () => {
      await t.share(f.holder);
      expect((await send('member', one)).status).toBe(200);
      await t.send(
        'manager',
        'delete',
        `/exemption-holders/${f.holder}/shares/${t.sharedHouseholdId}`,
      );
      expectNothing(await send('member', one), one.list);
      await t.share(f.holder);
      expect((await send('member', one)).status).toBe(200);
      await setMember(null);
      expectNotFound(await send('member', one));
    });

    it('stays while one of two households has its switch off', async () => {
      const second = await seedHousehold(t.app, {
        members: [{ userId: t.users.manager.id, role: 'admin' }, { userId: t.users.member.id }],
      });
      await t.share(f.holder);
      await t.share(f.holder, second);
      // Each of them once, so the order in which the households are found does not matter.
      for (const [off, on] of [
        [t.sharedHouseholdId, second],
        [second, t.sharedHouseholdId],
      ] as const) {
        await t.dataSource.query('UPDATE household SET share_exemption = (id <> $1)', [off]);
        expect((await send('member', one, on)).status).toBe(200);
      }
    });

    it('shows the moment of its access check when the year moves during the read', async () => {
      await t.share(f.holder);
      const before = (await send('member', one)).body;
      const [during] = await whileLocked(
        t.dataSource,
        HOLDERS_LOCK,
        [() => send('member', one)],
        moveYear,
      );
      expect([during!.status, during!.body]).toEqual([200, before]);
      // The next read shows that the change matters to this route.
      expect((await send('member', one)).body).not.toEqual(before);
    });
  });

  it.each(MANAGER_READS)('$route is never part of a share', async (one) => {
    await t.share(f.holder);
    for (const role of ['member', 'admin'] as const) {
      await setMember(role);
      expectNotFound(await send('member', one));
      expectNotFound(await send('member', one, t.hid()));
    }
  });

  it.each(WRITES)('$route by a reader answers 404 and changes nothing', async (one) => {
    await t.share(f.holder);
    const before = await everything();
    for (const role of ['member', 'admin'] as const) {
      await setMember(role);
      expectNotFound(await send('member', one));
      expectNotFound(await send('member', one, t.hid()));
    }
    expect(await everything()).toBe(before);
  });

  it('hides only the account of a usage from a reader', async () => {
    await t.share(f.holder);
    const single = `/exemption-usages/${f.usage}`;
    const list = `/exemption-years/${f.year}/usages?orderId=${f.order}`;
    const managers = (await t.send('manager', 'get', single)).body;
    expect(managers).toMatchObject({ accountId, note: 'Zinsen' });
    expect((await t.send('member', 'get', single)).body).toEqual({ ...managers, accountId: null });
    const page = (await t.send('manager', 'get', list)).body;
    expect(page.items).toEqual([managers]);
    expect((await t.send('member', 'get', list)).body).toEqual({
      ...page,
      items: [{ ...managers, accountId: null }],
    });
  });

  it('shows the year and the order like the manager sees them, with who shares it', async () => {
    await t.share(f.holder);
    const order = `/exemption-orders/${f.order}`;
    expect((await t.send('member', 'get', order)).body).toEqual(
      (await t.send('manager', 'get', order)).body,
    );
    const year = `/exemption-years/${f.year}`;
    const managers = (await t.send('manager', 'get', year)).body;
    expect(managers.holder).not.toHaveProperty('sharedByName');
    expect((await t.send('member', 'get', year)).body).toEqual({
      ...managers,
      holder: { ...managers.holder, sharedByName: 'Alex Muster' },
    });
  });

  it('keeps other holders, their orders and deleted usages out of a share', async () => {
    await t.share(f.holder);
    const own = await t.createYear('manager', [t.ownPersons.manager], 2025);
    const ownOrder = await t.createOrder(own);
    for (const path of [
      `/exemption-years/${own}`,
      `/exemption-years/${own}/usages`,
      `/exemption-orders/${ownOrder}`,
      `/exemption-years/${f.year}/usages?orderId=${ownOrder}`,
      `/exemption-usages/${f.deletedUsage}`,
    ]) {
      expectNotFound(await t.send('member', 'get', path));
    }
  });

  it('checks again with the read: a year that moved to another holder after the guard', async () => {
    await t.share(f.holder);
    const context = (record: 'exemptionYear' | 'exemptionOrder' | 'exemptionUsage', id: string) =>
      t.app
        .get(RecordAccess)
        .require(t.users.member.id, id, { record, actions: ['exemption.read'] });
    const [year, order, usage] = [
      await context('exemptionYear', f.year),
      await context('exemptionOrder', f.order),
      await context('exemptionUsage', f.usage),
    ];
    const reads = [
      () => t.app.get(ExemptionYearsService).read(year),
      () => t.app.get(ExemptionUsagesService).list(year, {}),
      () => t.app.get(ExemptionOrdersService).read(order),
      () => t.app.get(ExemptionUsagesService).read(usage),
    ];
    for (const read of reads) await expect(read()).resolves.toBeDefined();
    const moved = await t
      .send('manager', 'patch', `/exemption-years/${f.year}`)
      .send({ personIds: [f.person] });
    expect(moved.status).toBe(200);
    for (const read of reads) {
      await expect(read()).rejects.toMatchObject({ code: ErrorCode.NOT_FOUND });
    }
  });
});
