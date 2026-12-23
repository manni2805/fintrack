import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExclusiveSlot } from '../../src/common/exclusive-slot.js';
import { PDF_RENDER_SLOT } from '../../src/bookings/export/pdf-slot.js';
import { uuidv7 } from '../../src/common/uuid.js';
import { pdfContent } from '../pdf-text.js';
import type { Person } from './account-support.js';
import { BookingsTestApp } from './booking-support.js';
import { fieldCodes } from './goal-support.js';
import { auditEvents, seedAccount, seedBooking, seedGoal, seedRate, seedUser } from './support.js';

/** Reads the body as bytes, whatever its type. */
const binary = (response: Response, done: (error: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  response.on('data', (chunk: Buffer) => chunks.push(chunk));
  response.on('end', () => done(null, Buffer.concat(chunks)));
};

/** The lines of a CSV without quoting, cell by cell, after the byte order mark. */
const csvLines = (body: Buffer, separator = ';') =>
  body
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .split('\r\n')
    .filter((line) => line !== '')
    .map((line) => line.split(separator));

describe('exporting bookings (B11)', () => {
  const t = new BookingsTestApp();
  let hid: string;
  let account: string;
  let goal: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    // Every test starts with fresh limits and without a stored language.
    await t.dataSource.query('DELETE FROM rate_limit_counter');
    await t.dataSource.query('UPDATE user_preferences SET language_code = NULL');
    hid = await t.household();
    account = await seedAccount(t.app, hid, { name: 'Tagesgeld' });
    goal = await seedGoal(t.app, hid, account, { name: 'Urlaub' });
  });

  /** A booking created `minutes` after the clock of the tests. */
  const seed = (values: Parameters<typeof seedBooking>[3] = {}, goalId = goal, minutes = 0) => {
    const createdAt = new Date(t.clock.now().getTime() + minutes * 60_000);
    return seedBooking(t.app, hid, goalId, { id: uuidv7(createdAt), createdAt, ...values });
  };
  const exportOf = (person: Person, query: string, householdId = hid) =>
    t
      .send(person, 'get', `/households/${householdId}/bookings/export${query}`)
      .buffer(true)
      .parse(binary);
  const body = (response: Response) => response.body as Buffer;

  describe('CSV', () => {
    it('writes the bookings in German as a download that is never stored', async () => {
      await seed({
        bookingDate: '2026-05-04',
        amountCents: 123_450,
        note: 'Sonnenbrille',
        createdBy: t.users.editor.id,
      });
      const gone = await seedUser(t.app, { email: `gone-${randomUUID()}@example.org` });
      await seed(
        {
          bookingDate: '2026-06-01',
          type: 'out',
          amountCents: 5,
          source: 'rate',
          createdBy: gone.id,
        },
        goal,
        1,
      );
      await t.dataSource.query('DELETE FROM app_user WHERE id = $1', [gone.id]);

      const response = await exportOf('viewer', '?format=csv&lang=de');
      expect(response.status).toBe(200);
      expect(response.headers).toMatchObject({
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition':
          'attachment; filename="fintrack-transactions-all.csv"; filename*=UTF-8\'\'fintrack-transactions-all.csv',
        'cache-control': 'no-store',
      });
      expect(response.headers['etag']).toBeUndefined();
      expect(body(response).toString('utf8')).toBe(
        '\uFEFFDatum;Sparziel;Konto;Typ;Betrag;Notiz;Quelle;Von\r\n' +
          '2026-06-01;Urlaub;Tagesgeld;Auszahlung;-0,05;;Sparrate;Gelöschte Person\r\n' +
          '2026-05-04;Urlaub;Tagesgeld;Einzahlung;1234,50;Sonnenbrille;Von Hand;Max Mustermann\r\n',
      );
    });

    it('writes English with comma and decimal point', async () => {
      await seed({ bookingDate: '2026-05-04', amountCents: 123_450, note: 'Sunglasses' });
      const response = await exportOf('viewer', '?format=csv&lang=en');
      expect(body(response).toString('utf8')).toBe(
        '\uFEFFDate,Savings goal,Account,Type,Amount,Note,Source,By\r\n' +
          '2026-05-04,Urlaub,Tagesgeld,Deposit,1234.50,Sunglasses,Manual,Deleted user\r\n',
      );
    });

    it('defuses formulas in text cells only, never in amounts or dates', async () => {
      const formulas = await seedGoal(t.app, hid, account, { name: '+Urlaub' });
      await seed({ type: 'out', amountCents: 1_250, note: '=HYPERLINK("x")' }, formulas);
      await seed({ note: '@SUMME(A1)' }, formulas, 1);
      const response = await exportOf('viewer', `?format=csv&lang=de&goalId=${formulas}`);
      expect(body(response).toString('utf8').split('\r\n').slice(1, 3)).toEqual([
        "2026-12-14;'+Urlaub;Tagesgeld;Einzahlung;100,00;'@SUMME(A1);Von Hand;Gelöschte Person",
        `2026-12-14;'+Urlaub;Tagesgeld;Auszahlung;-12,50;"'=HYPERLINK(""x"")";Von Hand;Gelöschte Person`,
      ]);
    });

    it('leaves the account column out for a member who cannot see the accounts', async () => {
      const household = await t.household({ balances: false });
      const hidden = await seedAccount(t.app, household, { name: 'Geheim' });
      await seedBooking(t.app, household, await seedGoal(t.app, household, hidden));
      const viewer = csvLines(body(await exportOf('viewer', '?format=csv&lang=de', household)));
      expect(viewer[0]).toEqual(['Datum', 'Sparziel', 'Typ', 'Betrag', 'Notiz', 'Quelle', 'Von']);
      expect(viewer[1]).toHaveLength(7);
      const admin = csvLines(body(await exportOf('admin', '?format=csv&lang=de', household)));
      expect(admin[0]).toContain('Konto');
      expect(admin[1]).toContain('Geheim');
    });
  });

  describe('PDF', () => {
    it('writes the bookings in German with title, filter, table and totals', async () => {
      await seed({ bookingDate: '2026-05-04', amountCents: 123_450, note: 'Sonnenbrille' });
      await seed({ bookingDate: '2026-05-06', type: 'out', amountCents: 2_000 }, goal, 1);
      const response = await exportOf('viewer', `?format=pdf&lang=de&year=2026&month=5`);
      expect(response.status).toBe(200);
      expect(response.headers).toMatchObject({
        'content-type': 'application/pdf',
        'content-disposition':
          'attachment; filename="fintrack-transactions-2026-05.pdf"; filename*=UTF-8\'\'fintrack-transactions-2026-05.pdf',
        'cache-control': 'no-store',
      });
      expect(response.headers['etag']).toBeUndefined();
      const { pages } = pdfContent(body(response));
      expect(pages).toHaveLength(1);
      expect(pages[0]).toEqual([
        'Transaktionen · Wir zwei',
        'Jahr: 2026 · Monat: Mai',
        'Erstellt am 14. Dezember 2026, 10:00 Uhr',
        ...['Datum', 'Sparziel', 'Konto', 'Typ', 'Betrag', 'Notiz', 'Quelle', 'Von'],
        ...['06.05.2026', 'Urlaub', 'Tagesgeld', 'Auszahlung', '−\u00A020,00\u00A0€'],
        ...['Von Hand', 'Gelöschte Person'],
        ...['04.05.2026', 'Urlaub', 'Tagesgeld', 'Einzahlung', '+\u00A01.234,50\u00A0€'],
        ...['Sonnenbrille', 'Von Hand', 'Gelöschte Person'],
        ...['2 Transaktionen', 'Eingezahlt', '1.234,50\u00A0€', 'Ausgezahlt', '20,00\u00A0€'],
        ...['Saldo', '1.214,50\u00A0€', 'Seite 1 von 1'],
      ]);
    });

    it('writes English and names the filter by goal and account', async () => {
      await seed({ type: 'out', amountCents: 999 });
      const query = `?format=pdf&lang=en&goalId=${goal}&accountId=${account}&type=out`;
      const { pages } = pdfContent(body(await exportOf('admin', query)));
      expect(pages[0]?.slice(0, 2)).toEqual([
        'Transactions · Wir zwei',
        'Account: Tagesgeld · Savings goal: Urlaub · Type: Withdrawals',
      ]);
      expect(pages[0]).toContain('−\u00A0€9.99');
      expect(pages[0]).toContain('Page 1 of 1');
    });

    it('tells the day and time of the household', async () => {
      const household = await t.household();
      const update = 'UPDATE household SET time_zone = $2 WHERE id = $1';
      await t.dataSource.query(update, [household, 'Pacific/Kiritimati']);
      const { pages } = pdfContent(
        body(await exportOf('viewer', '?format=pdf&lang=en', household)),
      );
      expect(pages[0]).toContain('Created on 14 December 2026, 23:00');
    });

    it('names the untouched private household with its translated name', async () => {
      const own = t.users.viewer.householdId;
      await seedBooking(t.app, own, await seedGoal(t.app, own, await seedAccount(t.app, own)));
      const { pages } = pdfContent(body(await exportOf('viewer', '?format=pdf&lang=en', own)));
      expect(pages[0]?.slice(0, 2)).toEqual(['Transactions · Private', 'All transactions']);
    });

    it('leaves the account column out for a member who cannot see the accounts', async () => {
      const household = await t.household({ balances: false });
      await seedBooking(
        t.app,
        household,
        await seedGoal(t.app, household, await seedAccount(t.app, household, { name: 'Geheim' })),
      );
      const { pages } = pdfContent(
        body(await exportOf('viewer', '?format=pdf&lang=de', household)),
      );
      expect(pages[0]).not.toContain('Konto');
      expect(pages[0]).not.toContain('Geheim');
    });
  });

  describe('language', () => {
    const store = (person: Person, language: string) =>
      t.dataSource.query('UPDATE user_preferences SET language_code = $1 WHERE user_id = $2', [
        language,
        t.users[person].id,
      ]);

    it('takes `lang`, then the stored language, then Accept-Language, then English', async () => {
      const first = async (query: string, acceptLanguage?: string) => {
        const pending = exportOf('viewer', `?format=csv${query}`);
        if (acceptLanguage !== undefined) void pending.set('Accept-Language', acceptLanguage);
        return body(await pending)
          .toString('utf8')
          .split(/[;,]/)[0];
      };
      expect(await first('')).toBe('\uFEFFDate');
      expect(await first('', 'de-DE,en;q=0.5')).toBe('\uFEFFDatum');
      expect(await first('', 'fr')).toBe('\uFEFFDate');
      await store('viewer', 'de');
      expect(await first('', 'en')).toBe('\uFEFFDatum');
      expect(await first('&lang=en', 'de')).toBe('\uFEFFDate');
    });
  });

  describe('filters', () => {
    /** The notes of the export, in its order, and those of the list with the same filter. */
    const both = async (person: Person, query: string) => {
      const exported = csvLines(body(await exportOf(person, `?format=csv&lang=de${query}`)));
      const listed = await t.send(
        person,
        'get',
        `/households/${hid}/bookings?pageSize=100${query}`,
      );
      const notes = (listed.body as { items: { note: string }[] }).items.map((item) => item.note);
      return { exported: exported.slice(1).map((cells) => cells[5]), listed: notes };
    };

    it('holds exactly the bookings of the list, newest first, for every filter', async () => {
      const otherAccount = await seedAccount(t.app, hid);
      const otherGoal = await seedGoal(t.app, hid, otherAccount);
      const repeating = await seedGoal(t.app, hid, account, { cycleNo: 2 });
      const rate = await seedRate(t.app, hid, goal);
      await seed({ note: 'a', bookingDate: '2025-01-15' }, goal, 1);
      await seed({ note: 'b', bookingDate: '2025-03-15', type: 'out' }, goal, 2);
      await seed({ note: 'c', bookingDate: '2026-01-31' }, otherGoal, 3);
      await seed({ note: 'd', bookingDate: '2026-12-01', cycleNo: 1 }, repeating, 4);
      await seed({ note: 'e', bookingDate: '2026-12-02', cycleNo: 2, type: 'out' }, repeating, 5);
      await seed({ note: 'f', bookingDate: '2026-02-01', source: 'rate', rateId: rate }, goal, 6);
      await seed({ note: 'gone', deletedAt: t.clock.now() }, goal, 7);

      for (const [query, notes] of [
        ['', ['e', 'd', 'f', 'c', 'b', 'a']],
        ['&year=2025', ['b', 'a']],
        ['&year=2025&year=2026&month=1', ['c', 'a']],
        [`&accountId=${otherAccount}`, ['c']],
        [`&goalId=${goal}&goalId=${otherGoal}`, ['f', 'c', 'b', 'a']],
        ['&type=out', ['e', 'b']],
        [`&goalId=${repeating}&cycleNo=2`, ['e']],
        [`&rateId=${rate}`, ['f']],
        ['&year=2024', []],
      ] as const) {
        const result = await both('admin', query);
        expect([query, result.exported]).toEqual([query, notes]);
        expect([query, result.listed]).toEqual([query, notes]);
      }
    });

    it.each<[string, string, Record<string, string>]>([
      ['no format', '', { format: 'IS_IN' }],
      ['an unknown format', '?format=xlsx', { format: 'IS_IN' }],
      ['an unknown language', '?format=csv&lang=fr', { lang: 'IS_IN' }],
      ['a page', '?format=csv&page=1', { page: 'UNKNOWN_FIELD' }],
      ['a year before 2000', '?format=csv&year=1999', { year: 'MIN' }],
      ['the month 13', '?format=pdf&month=13', { month: 'MAX' }],
      ['a goal that is no UUID', '?format=csv&goalId=1', { goalId: 'IS_UUID' }],
      ['an unknown type', '?format=csv&type=transfer', { type: 'IS_IN' }],
      ['a cycle without a goal', '?format=csv&cycleNo=1', { cycleNo: 'CYCLE_NEEDS_GOAL' }],
    ])('refuses %s', async (_, query, errors) => {
      const response = await t.send('viewer', 'get', `/households/${hid}/bookings/export${query}`);
      expect(response.status).toBe(400);
      expect(fieldCodes(response)).toEqual(errors);
    });

    it('answers 404 for a filter value that the user cannot use', async () => {
      const foreign = await t.household();
      const foreignAccount = await seedAccount(t.app, foreign);
      const hiddenRates = await t.household({ rates: false, balances: false });
      const hiddenAccount = await seedAccount(t.app, hiddenRates);
      const hiddenRate = await seedRate(
        t.app,
        hiddenRates,
        await seedGoal(t.app, hiddenRates, hiddenAccount),
      );
      for (const [query, household] of [
        [`&goalId=${randomUUID()}`, hid],
        [`&goalId=${await seedGoal(t.app, foreign, foreignAccount)}`, hid],
        [`&accountId=${foreignAccount}`, hid],
        [`&accountId=${hiddenAccount}`, hiddenRates],
        [`&rateId=${hiddenRate}`, hiddenRates],
      ] as const) {
        const response = await exportOf('viewer', `?format=csv${query}`, household);
        expect([query, response.status]).toEqual([query, 404]);
      }
    });
  });

  describe('access', () => {
    it.each<[Person, boolean, number]>([
      ['admin', true, 200],
      ['admin', false, 200],
      ['editor', true, 200],
      ['editor', false, 404],
      ['viewer', true, 200],
      ['viewer', false, 404],
      ['stranger', true, 404],
    ])('answers %s with shared goals %s: %i', async (person, goals, status) => {
      const household = await t.household({ goals });
      expect((await exportOf(person, '?format=csv', household)).status).toBe(status);
    });

    it('needs a session', async () => {
      const path = `/api/households/${hid}/bookings/export?format=csv`;
      expect((await request(t.server).get(path)).status).toBe(401);
    });
  });

  describe('limits', () => {
    /** Moves the clock to the start of the next window of this length. */
    const startOfWindow = (windowMs: number) =>
      t.clock.advance(windowMs - (t.clock.now().getTime() % windowMs));
    /** `count` deposits of 1 cent in one statement. */
    const seedMany = (count: number) =>
      t.dataSource.query(
        `INSERT INTO booking (id, household_id, goal_id, cycle_no, type, amount_cents, booking_date,
                              created_at)
         SELECT gen_random_uuid(), $1, $2, 1, 'in', 1, '2026-01-01', $3
           FROM generate_series(1, $4)`,
        [hid, goal, t.clock.now(), count],
      );

    it('exports 10,000 bookings and refuses one more with 422 before building anything', async () => {
      await seedMany(10_000);
      const full = await exportOf('viewer', '?format=csv');
      expect(full.status).toBe(200);
      expect(csvLines(body(full), ',')).toHaveLength(10_001);

      await seed({ note: 'one more' });
      const response = await t.send(
        'viewer',
        'get',
        `/households/${hid}/bookings/export?format=pdf`,
      );
      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({
        code: ErrorCode.EXPORT_TOO_LARGE,
        params: { limit: 10_000, count: 10_001 },
      });
      // A narrower filter fits again.
      expect((await exportOf('viewer', '?format=csv&year=2026&month=12')).status).toBe(200);
    });

    it('allows 10 exports a minute per account', async () => {
      startOfWindow(60_000);
      for (let i = 0; i < 10; i++)
        expect((await exportOf('viewer', '?format=csv')).status).toBe(200);
      const limited = await exportOf('viewer', '?format=csv');
      expect(limited.status).toBe(429);
      expect(limited.headers['retry-after']).toBe('60');
      expect((await exportOf('editor', '?format=csv')).status).toBe(200);
      t.clock.advance(60_000);
      expect((await exportOf('viewer', '?format=csv')).status).toBe(200);
    });

    it('allows 60 exports an hour per account', async () => {
      startOfWindow(60 * 60_000);
      const from = (address: string) =>
        exportOf('viewer', '?format=csv').set('X-Forwarded-For', address);
      // From another address each minute, so only the limits of the account count.
      for (let minute = 0; minute < 6; minute++) {
        for (let i = 0; i < 10; i++) expect((await from(`192.0.2.${minute}`)).status).toBe(200);
        t.clock.advance(60_000);
      }
      const limited = await from('192.0.2.99');
      expect(limited.status).toBe(429);
      expect(limited.headers['retry-after']).toBe(String(54 * 60));
      t.clock.advance(54 * 60_000);
      expect((await from('192.0.2.99')).status).toBe(200);
    });

    it('allows 30 exports in 15 minutes per client address', async () => {
      startOfWindow(15 * 60_000);
      const from = (person: Person, householdId = hid) =>
        exportOf(person, '?format=csv', householdId).set('X-Forwarded-For', '198.51.100.7');
      for (const person of ['admin', 'editor', 'viewer'] as const) {
        for (let i = 0; i < 10; i++) expect((await from(person)).status).toBe(200);
      }
      const own = t.users.stranger.householdId;
      const limited = await from('stranger', own);
      expect(limited.status).toBe(429);
      expect(limited.headers['retry-after']).toBe(String(15 * 60));
      expect(JSON.parse(body(limited).toString('utf8'))).toMatchObject({
        code: ErrorCode.RATE_LIMITED,
      });
      const elsewhere = exportOf('stranger', '?format=csv', own).set(
        'X-Forwarded-For',
        '198.51.100.8',
      );
      expect((await elsewhere).status).toBe(200);
    });
  });

  describe('one PDF at a time', () => {
    // The 503 after 20 seconds is covered by the unit tests of the slot: waiting that long here, or
    // faking the timers of the whole process with its database pool, would cost more than it shows.
    it('lets a PDF wait for the one before it, and never a CSV', async () => {
      await seed();
      const slot = t.app.get<ExclusiveSlot>(PDF_RENDER_SLOT);
      let release!: () => void;
      const held = slot.run(() => new Promise<void>((resolve) => (release = resolve)));

      expect((await exportOf('viewer', '?format=csv')).status).toBe(200);
      const pdf = exportOf('viewer', '?format=pdf').then((response) => response);
      await vi.waitFor(() => expect(slot.waiting).toBe(1), { timeout: 5_000 });
      release();
      await held;
      const response = await pdf;
      expect(response.status).toBe(200);
      expect(pdfContent(body(response)).pages).toHaveLength(1);
      expect(slot.waiting).toBe(0);
    });
  });

  describe('audit', () => {
    it('records each successful export with its format and number of bookings', async () => {
      await seed();
      await seed({}, goal, 1);
      for (const query of [
        `?format=pdf&goalId=${goal}`,
        '?format=csv&year=2024',
        '?format=csv&cycleNo=1',
      ]) {
        await exportOf('viewer', query);
        t.clock.advance(1_000);
      }
      // The export that failed (a cycle without a goal) is not recorded.
      const events = (await auditEvents(t.app, 'bookings.exported')).filter(
        (event) => event.household_id === hid,
      );
      expect(events).toEqual([
        {
          actor_user_id: t.users.viewer.id,
          household_id: hid,
          target_type: 'household',
          target_id: hid,
          meta: { format: 'pdf', rows: 2 },
        },
        {
          actor_user_id: t.users.viewer.id,
          household_id: hid,
          target_type: 'household',
          target_id: hid,
          meta: { format: 'csv', rows: 0 },
        },
      ]);
    });
  });
});
