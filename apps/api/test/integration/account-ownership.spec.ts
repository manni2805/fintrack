import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountsTestApp, type Person } from './account-support.js';
import { seedAccount } from './support.js';

/** Ownership of an account ends with the membership (ADR 0011). */
describe('accounts of a member who goes', () => {
  const t = new AccountsTestApp();
  let hid: string;
  let own: string;
  let others: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    own = await seedAccount(t.app, hid, {
      ownerId: t.users.viewer.id,
      name: 'Eigenes',
      balanceCents: 4200,
    });
    others = await seedAccount(t.app, hid, { ownerId: t.users.editor.id, name: 'Fremdes' });
  });

  const owners = async (householdId = hid) =>
    Object.fromEntries((await t.stored(householdId)).map(({ id, ownerId }) => [id, ownerId]));
  const leave = (person: Person) => t.send(person, 'post', `/households/${hid}/leave`);
  const remove = (person: Person) =>
    t.send('admin', 'delete', `/households/${hid}/members/${t.users[person].id}`);

  it.each([
    ['leaves', () => leave('viewer')],
    ['is removed', () => remove('viewer')],
  ])('keeps the account without an owner if the member %s', async (_, go) => {
    const elsewhere = await t.household();
    const kept = await seedAccount(t.app, elsewhere, { ownerId: t.users.viewer.id });
    const before = await t.stored(hid);

    expect((await go()).status).toBe(204);

    const expected = before.map((account) =>
      account.id === own ? { ...account, ownerId: null } : account,
    );
    expect(await t.stored(hid)).toEqual(expected);
    expect(await owners(elsewhere)).toEqual({ [kept]: t.users.viewer.id });
  });

  it('does not give the account back to a member who returns', async () => {
    await leave('viewer');
    await t.dataSource.query(
      `INSERT INTO household_member (household_id, user_id, role, can_edit)
       VALUES ($1, $2, 'member', false)`,
      [hid, t.users.viewer.id],
    );
    const response = await t.send('viewer', 'get', `/accounts/${own}`);
    expect(response.body).toMatchObject({ id: own, ownedByMe: false });
    const edit = await t.send('viewer', 'patch', `/accounts/${own}`).send({ name: 'Neu' });
    expect(edit.status).toBe(403);
  });

  it('changes no owner if the departure is refused', async () => {
    const admins = await seedAccount(t.app, hid, { ownerId: t.users.admin.id });
    expect((await leave('admin')).status).toBe(409);
    const missing = await t.send('admin', 'delete', `/households/${hid}/members/${randomUUID()}`);
    expect(missing.status).toBe(404);
    expect(await owners()).toEqual({
      [own]: t.users.viewer.id,
      [others]: t.users.editor.id,
      [admins]: t.users.admin.id,
    });
  });

  it('deletes the accounts with a dissolved household, and no others', async () => {
    const elsewhere = await t.household();
    await seedAccount(t.app, elsewhere);
    expect((await t.send('admin', 'delete', `/households/${hid}`)).status).toBe(204);
    expect(await t.stored(hid)).toEqual([]);
    expect(await t.stored(elsewhere)).toHaveLength(1);
  });
});
