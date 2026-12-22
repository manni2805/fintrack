import { randomUUID } from 'node:crypto';
import { type BankInfo, ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BankLogo } from '../../src/banks/bank-logo.entity.js';
import { LOGO_CONVERSION_SLOT } from '../../src/banks/logo-slot.js';
import type { ExclusiveSlot } from '../../src/common/exclusive-slot.js';
import { SVG, animatedWebp, blackPng, jpeg, jpegWithLocation, png, webp } from '../images.js';
import { AccountsTestApp, type Person } from './account-support.js';
import { cookieHeader, signIn } from './support.js';

const MEGABYTE = 1024 * 1024;

/** `PUT` and `DELETE /api/households/:hid/bank-logos/:bankKey` (B27, ADR 0029). */
describe('changing bank logos', () => {
  const t = new AccountsTestApp();
  let household: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    household = await t.household();
    // A new window of the rate limit.
    t.clock.advance(15 * 60 * 1000);
  });

  const url = (bankKey = 'ing', hid = household) => `/households/${hid}/bank-logos/${bankKey}`;
  const upload = (
    person: Person,
    image: Buffer,
    { bankKey = 'ing', hid = household, type = 'image/png' } = {},
  ) => t.send(person, 'put', url(bankKey, hid)).set('Content-Type', type).send(image);
  const remove = (person: Person, bankKey?: string, hid?: string) =>
    t.send(person, 'delete', url(bankKey, hid));
  const stored = (hid = household) =>
    t.dataSource.getRepository(BankLogo).find({ where: { householdId: hid } });
  const answer = (response: request.Response) => [response.status, response.body.code];

  it.each([
    ['PNG', png],
    ['JPEG', jpeg],
    ['WebP', webp],
  ])('stores a %s as a small PNG for every member', async (_, image) => {
    const original = await image();
    const response = await upload('admin', original);
    expect(response.status).toBe(200);
    const bank = response.body as BankInfo;
    expect(bank).toEqual({ key: 'ing', name: 'ING', logoVersion: expect.any(String) });

    const [logo, ...others] = await stored();
    expect(others).toEqual([]);
    expect(logo).toMatchObject({
      bankKey: 'ing',
      version: bank.logoVersion,
      uploadedBy: t.users.admin.id,
      uploadedAt: t.clock.now(),
    });
    expect(await sharp(logo!.image).metadata()).toMatchObject({
      format: 'png',
      width: 128,
      height: 128,
    });
    const shown = await t.send('viewer', 'get', url());
    expect(shown.body).toEqual(logo!.image);
    expect(shown.headers['etag']).toBe(`"${bank.logoVersion}"`);
  });

  it('replaces a logo and gives it a new version, also for the same image', async () => {
    const image = await png();
    const first = (await upload('admin', image)).body as BankInfo;
    const second = (await upload('admin', image)).body as BankInfo;
    expect(second.logoVersion).not.toBe(first.logoVersion);
    expect((await stored()).map(({ version }) => version)).toEqual([second.logoVersion]);
    const old = await t.send('viewer', 'get', url()).set('If-None-Match', `"${first.logoVersion}"`);
    expect(old.status).toBe(200);
  });

  it('works in the private household too', async () => {
    const hid = t.users.viewer.householdId;
    expect((await upload('viewer', await png(), { hid })).status).toBe(200);
  });

  it('goes by the content, not by the header', async () => {
    const image = await png();
    for (const type of ['image/jpeg', 'image/svg+xml', 'application/octet-stream', 'text/plain']) {
      expect([type, (await upload('admin', image, { type })).status]).toEqual([type, 200]);
    }
    expect(answer(await upload('admin', SVG, { type: 'image/png' }))).toEqual([
      415,
      ErrorCode.IMAGE_TYPE_UNSUPPORTED,
    ]);
  });

  it('keeps nothing of the metadata of a photo', async () => {
    const photo = await jpegWithLocation();
    expect((await upload('admin', photo, { type: 'image/jpeg' })).status).toBe(200);
    const [logo] = await stored();
    expect((await sharp(logo!.image).metadata()).exif).toBeUndefined();
    expect(logo!.image.includes('Musterkamera')).toBe(false);
  });

  it.each<[string, () => Buffer | Promise<Buffer>, number, string, object]>([
    ['an SVG', () => SVG, 415, ErrorCode.IMAGE_TYPE_UNSUPPORTED, {}],
    ['an animated WebP', animatedWebp, 415, ErrorCode.IMAGE_TYPE_UNSUPPORTED, {}],
    ['nothing', () => Buffer.alloc(0), 415, ErrorCode.IMAGE_TYPE_UNSUPPORTED, {}],
    [
      'a small file with huge dimensions',
      () => blackPng(20_000, 20_000),
      422,
      ErrorCode.IMAGE_DIMENSIONS_TOO_LARGE,
      { maxSide: 4096 },
    ],
    [
      'a damaged file',
      async () => (await png()).subarray(0, 60),
      422,
      ErrorCode.IMAGE_UNREADABLE,
      {},
    ],
    [
      'more than 2 MB',
      () => Buffer.alloc(2 * MEGABYTE + 1),
      413,
      ErrorCode.IMAGE_TOO_LARGE,
      { maxMegabytes: 2 },
    ],
  ])('refuses %s and keeps the logo there is', async (_, image, status, code, params) => {
    const before = (await upload('admin', await png())).body as BankInfo;
    const response = await upload('admin', await image());
    expect(response.body).toMatchObject({ status, code, params });
    expect(response.headers['content-type']).toMatch('application/problem+json');
    expect((await stored()).map(({ version }) => version)).toEqual([before.logoVersion]);
  });

  it('takes a file of exactly 2 MB', async () => {
    const image = await png();
    // Bytes after the end of a PNG do not belong to it.
    const padded = Buffer.concat([image, Buffer.alloc(2 * MEGABYTE - image.length)]);
    expect((await upload('admin', padded)).status).toBe(200);
  });

  it('removes a logo, and a second time changes nothing', async () => {
    await upload('admin', await png());
    await upload('admin', await png(), { bankKey: 'dkb' });
    for (let i = 0; i < 2; i += 1) {
      const response = await remove('admin');
      expect([response.status, response.text]).toEqual([204, '']);
    }
    expect((await stored()).map(({ bankKey }) => bankKey)).toEqual(['dkb']);
    expect((await t.send('viewer', 'get', url())).status).toBe(404);
  });

  it('answers 404 for a key that is not in the catalogue', async () => {
    for (const bankKey of ['meine-bank', 'ING', 'constructor']) {
      expect(answer(await upload('admin', await png(), { bankKey }))).toEqual([
        404,
        ErrorCode.NOT_FOUND,
      ]);
      expect(answer(await remove('admin', bankKey))).toEqual([404, ErrorCode.NOT_FOUND]);
    }
    expect(await stored()).toEqual([]);
  });

  it('answers 403 to members who are no admin, 404 to everybody else, and changes nothing', async () => {
    await upload('admin', await png());
    const before = await stored();
    const image = await jpeg();
    for (const [person, status, code] of [
      ['editor', 403, ErrorCode.FORBIDDEN],
      ['viewer', 403, ErrorCode.FORBIDDEN],
      ['stranger', 404, ErrorCode.NOT_FOUND],
    ] as const) {
      expect([person, ...answer(await upload(person, image))]).toEqual([person, status, code]);
      expect([person, ...answer(await remove(person))]).toEqual([person, status, code]);
    }
    expect(answer(await upload('admin', image, { hid: randomUUID() }))).toEqual([
      404,
      ErrorCode.NOT_FOUND,
    ]);
    expect(await stored()).toEqual(before);
  });

  it('answers 401 without a session and 403 without the CSRF token or from another origin', async () => {
    await upload('admin', await png());
    const before = await stored();
    const session = await signIn(t.server, t.users.admin);
    for (const method of ['put', 'delete'] as const) {
      const call = () => request(t.server)[method](`/api${url()}`);
      expect(answer(await call())).toEqual([401, ErrorCode.UNAUTHENTICATED]);
      expect(answer(await call().set('Cookie', cookieHeader(session.token)))).toEqual([
        403,
        ErrorCode.CSRF_INVALID,
      ]);
      expect(
        answer(await t.send('admin', method, url()).set('Origin', 'https://evil.example')),
      ).toEqual([403, ErrorCode.CSRF_INVALID]);
    }
    expect(await stored()).toEqual(before);
  });

  it('allows 30 uploads in 15 minutes per account', async () => {
    const other = await t.household();
    for (let i = 0; i < 30; i += 1) {
      const hid = i % 2 === 0 ? household : other;
      expect((await upload('admin', SVG, { hid })).status).toBe(415);
    }
    const refused = await upload('admin', await png());
    expect(answer(refused)).toEqual([429, ErrorCode.RATE_LIMITED]);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    // Removing is not limited, and neither is anybody else.
    expect((await remove('admin')).status).toBe(204);
    const hid = t.users.viewer.householdId;
    expect((await upload('viewer', await png(), { hid })).status).toBe(200);
  });

  it('converts one image at a time', async () => {
    const slot = t.app.get<ExclusiveSlot>(LOGO_CONVERSION_SLOT);
    let release!: () => void;
    const busy = slot.run(() => new Promise<void>((resolve) => (release = resolve)));
    const image = await png();
    const waiting = upload('admin', image).then((response) => response);
    await expect.poll(() => slot.waiting).toBe(1);
    expect(await stored()).toEqual([]);
    release();
    await busy;
    expect((await waiting).status).toBe(200);
  });

  it('goes with the household', async () => {
    await upload('admin', await png());
    expect((await t.send('admin', 'delete', `/households/${household}`)).status).toBe(204);
    expect(await stored()).toEqual([]);
  });
});
