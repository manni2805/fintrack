import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Person } from './account-support.js';
import { RatesTestApp } from './rate-support.js';
import { seedAccount, seedGoal, seedRate } from './support.js';
import { inTimeZone } from './time-zone.js';

/** The savings rates of a member who goes keep running in nobody's name (ADR 0011, ADR 0025). */
describe('savings rates of a member who goes', () => {
  inTimeZone('Pacific/Apia');
  const t = new RatesTestApp();
  let hid: string;
  let goal: string;
  let own: string;
  let others: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid));
    own = await seedRate(t.app, hid, goal, { createdBy: t.users.editor.id });
    others = await seedRate(t.app, hid, goal, { createdBy: t.users.admin.id });
  });

  const creators = async (householdId = hid) =>
    Object.fromEntries(
      (await t.storedRates(householdId)).map(({ id, createdBy }) => [id, createdBy]),
    );
  const leave = (person: Person) => t.send(person, 'post', `/households/${hid}/leave`);
  const remove = (person: Person) =>
    t.send('admin', 'delete', `/households/${hid}/members/${t.users[person].id}`);

  it.each([
    ['leaves', () => leave('editor')],
    ['is removed', () => remove('editor')],
  ])('keeps the rate running without a creator if the member %s', async (_, go) => {
    const elsewhere = await t.household();
    const kept = await seedRate(
      t.app,
      elsewhere,
      await seedGoal(t.app, elsewhere, await seedAccount(t.app, elsewhere)),
      { createdBy: t.users.editor.id },
    );
    const before = await t.storedRates(hid);

    expect((await go()).status).toBe(204);

    expect(await t.storedRates(hid)).toEqual(
      before.map((rate) => (rate.id === own ? { ...rate, createdBy: null } : rate)),
    );
    expect(await creators(elsewhere)).toEqual({ [kept]: t.users.editor.id });
    // The rate books today's date in nobody's name.
    await t.bookDue(hid, own, '2026-12-14');
    expect(await t.storedBookings(hid)).toMatchObject([
      { rateId: own, source: 'rate', createdBy: null },
    ]);
  });

  it('changes no creator if the departure is refused', async () => {
    const admins = await seedRate(t.app, hid, goal, { createdBy: t.users.admin.id });
    expect((await leave('admin')).status).toBe(409);
    const missing = await t.send('admin', 'delete', `/households/${hid}/members/${randomUUID()}`);
    expect(missing.status).toBe(404);
    expect(await creators()).toEqual({
      [own]: t.users.editor.id,
      [others]: t.users.admin.id,
      [admins]: t.users.admin.id,
    });
  });

  it('changes no creator if the member loses the right to edit', async () => {
    const response = await t
      .send('admin', 'patch', `/households/${hid}/members/${t.users.editor.id}`)
      .send({ canEdit: false });
    expect(response.status).toBe(200);
    expect(await creators()).toEqual({ [own]: t.users.editor.id, [others]: t.users.admin.id });
  });
});
