import { randomUUID } from 'node:crypto';
import { BANKS, type BankInfo, type BankKey, ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BankLogo } from '../../src/banks/bank-logo.entity.js';
import { png } from '../images.js';
import { AccountsTestApp, PEOPLE, type Person } from './account-support.js';

/** `GET /api/households/:hid/banks` and `GET …/bank-logos/:bankKey` (S17, ADR 0029). */
describe('reading banks and logos', () => {
  const t = new AccountsTestApp();
  let household: string;
  let image: Buffer;
  const version = randomUUID();

  const seedLogo = (householdId: string, bankKey: BankKey, values: Partial<BankLogo> = {}) =>
    t.dataSource.getRepository(BankLogo).insert({
      householdId,
      bankKey,
      image,
      version: randomUUID(),
      uploadedBy: null,
      uploadedAt: t.clock.now(),
      ...values,
    });

  beforeAll(async () => {
    await t.start();
    image = await png(128, 128);
    // Logos do not depend on what the household shares.
    household = await t.household({ balances: false, goals: false, rates: false });
    await seedLogo(household, 'ing', { version });
  });
  afterAll(() => t.stop());

  const banks = (person: Person, hid = household) =>
    t.send(person, 'get', `/households/${hid}/banks`);
  const logo = (person: Person, bankKey = 'ing', hid = household) =>
    t.send(person, 'get', `/households/${hid}/bank-logos/${bankKey}`);

  it('lists the catalogue in its order, with the version of an own logo and no image', async () => {
    const response = await banks('admin');
    expect(response.status).toBe(200);
    expect(response.body).toEqual(
      BANKS.map(({ key, name }): BankInfo => ({
        key,
        name,
        logoVersion: key === 'ing' ? version : null,
      })),
    );
  });

  it('shows both to every member', async () => {
    for (const person of PEOPLE.filter((name) => name !== 'stranger')) {
      expect([person, (await banks(person)).status]).toEqual([person, 200]);
      expect([person, (await logo(person)).status]).toEqual([person, 200]);
    }
  });

  it('answers the image so that a browser can only draw it', async () => {
    const response = await logo('viewer');
    expect(response.body).toEqual(image);
    expect(response.headers).toMatchObject({
      'content-type': 'image/png',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
      'cross-origin-resource-policy': 'same-origin',
      'cache-control': 'private, no-cache',
      etag: `"${version}"`,
    });
  });

  it('answers 304 while the logo is the same, but never without a session', async () => {
    const same = await logo('viewer').set('If-None-Match', `"${version}"`);
    expect([same.status, same.text]).toEqual([304, '']);
    const other = await logo('viewer').set('If-None-Match', `"${randomUUID()}"`);
    expect(other.status).toBe(200);
    const signedOut = await request(t.server)
      .get(`/api/households/${household}/bank-logos/ing`)
      .set('If-None-Match', `"${version}"`);
    expect([signedOut.status, signedOut.body.code]).toEqual([401, ErrorCode.UNAUTHENTICATED]);
  });

  it('answers 404 for a bank without a logo and for a key that is not in the catalogue', async () => {
    for (const bankKey of ['dkb', 'meine-bank', 'ING', '..%2Fing', 'constructor']) {
      const response = await logo('admin', bankKey);
      expect([bankKey, response.status, response.body.code]).toEqual([
        bankKey,
        404,
        ErrorCode.NOT_FOUND,
      ]);
    }
  });

  it('answers 401 without a session', async () => {
    for (const path of ['banks', 'bank-logos/ing']) {
      const response = await request(t.server).get(`/api/households/${household}/${path}`);
      expect([response.status, response.body.code]).toEqual([401, ErrorCode.UNAUTHENTICATED]);
    }
  });

  it('answers 404 for another household, and never shows its logo in the own one', async () => {
    for (const response of [await banks('stranger'), await logo('stranger')]) {
      expect([response.status, response.body.code]).toEqual([404, ErrorCode.NOT_FOUND]);
    }
    const own = t.users.stranger.householdId;
    expect((await logo('stranger', 'ing', own)).status).toBe(404);
    const list = (await banks('stranger', own)).body as BankInfo[];
    expect(list.filter(({ logoVersion }) => logoVersion !== null)).toEqual([]);
  });
});
