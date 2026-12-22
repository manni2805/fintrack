import { ErrorCode, type HouseholdDetail, type MeResponse } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountsTestApp, type Person } from './account-support.js';
import { SAME_ORIGIN, auditEvents } from './support.js';

/** The time zone of a household (S13, ADR 0031): who sees it, who changes it, and to what. */
describe('the time zone of a household', () => {
  const t = new AccountsTestApp();
  let hid: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
  });

  const change = (person: Person, timeZone: unknown, householdId = hid) =>
    t.send(person, 'patch', `/households/${householdId}`).send({ timeZone } as object);
  const stored = async (householdId = hid) =>
    (
      (await t.dataSource.query('SELECT time_zone FROM household WHERE id = $1', [
        householdId,
      ])) as { time_zone: string }[]
    )[0]?.time_zone;

  it('is Berlin at first and is changed by an admin; every member sees it', async () => {
    expect(await stored()).toBe('Europe/Berlin');
    const response = await change('admin', 'America/New_York');
    expect(response.status).toBe(200);
    expect(response.body as HouseholdDetail).toMatchObject({
      id: hid,
      name: 'Wir zwei',
      shareGoals: true,
      timeZone: 'America/New_York',
    });
    expect(await stored()).toBe('America/New_York');

    const detail = await t.send('viewer', 'get', `/households/${hid}`);
    expect(detail.body).toMatchObject({ timeZone: 'America/New_York' });
    const list = (await t.send('viewer', 'get', '/households')).body as HouseholdDetail[];
    expect(list.find(({ id }) => id === hid)).toMatchObject({ timeZone: 'America/New_York' });
    const me = (await t.send('viewer', 'get', '/auth/me')).body as MeResponse;
    expect(me.households.find(({ id }) => id === hid)).toMatchObject({
      timeZone: 'America/New_York',
    });
    // The other households of the member keep theirs.
    expect(me.households.find(({ isPrivate }) => isPrivate)).toMatchObject({
      timeZone: 'Europe/Berlin',
    });
  });

  it('can be changed in the private household too', async () => {
    const { householdId } = t.users.viewer;
    const response = await change('viewer', 'Asia/Kathmandu', householdId);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ isPrivate: true, timeZone: 'Asia/Kathmandu' });
  });

  it('stays when something else is changed', async () => {
    await change('admin', 'Asia/Tokyo');
    await t.send('admin', 'patch', `/households/${hid}`).send({ shareRates: false });
    expect(await stored()).toBe('Asia/Tokyo');
  });

  it('is in the audit log as a change, without its name', async () => {
    await change('admin', 'Asia/Tokyo');
    const events = (await auditEvents(t.app, 'household.updated')).filter(
      (event) => event.household_id === hid,
    );
    expect(events.map((event) => event.meta)).toEqual([{ renamed: false, timeZoneChanged: true }]);
  });

  it.each([
    ['an unknown name', 'Europe/Atlantis'],
    ['an offset', '+01:00'],
    ['an empty text', ''],
    ['null', null],
    ['a number', 60],
    ['a very long text', `Europe/${'x'.repeat(100)}`],
  ])('refuses %s', async (_case, timeZone) => {
    const response = await change('admin', timeZone);
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      errors: { timeZone: { code: 'TIME_ZONE_UNKNOWN' } },
    });
    expect(await stored()).toBe('Europe/Berlin');
  });

  it('is not changed by a member who is not an admin (403), nor by somebody else (404)', async () => {
    const member = await change('editor', 'Asia/Tokyo');
    expect(member.status).toBe(403);
    expect(member.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
    const outsider = await change('stranger', 'Asia/Tokyo');
    expect(outsider.status).toBe(404);
    expect(outsider.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
    const anonymous = await request(t.server)
      .patch(`/api/households/${hid}`)
      .set(SAME_ORIGIN)
      .send({ timeZone: 'Asia/Tokyo' });
    expect(anonymous.status).toBe(401);
    expect(await stored()).toBe('Europe/Berlin');
  });
});
