import { TestBed } from '@angular/core/testing';
import { GOAL_ID, SAVINGS_ID, bookingInfo } from '../../../testing/accounts';
import { PRIVATE_ID } from '../../../testing/households';
import { http, me, provideTestApp, settle, startSession } from '../../../testing/test-app';
import { BookingsService } from './bookings.service';

const URL = `/api/households/${PRIVATE_ID}/bookings`;

/** `count` bookings with the ids b1, b2 … */
const some = (count: number, from = 1) =>
  Array.from({ length: count }, (_, i) => bookingInfo({ id: `b${from + i}` }));

describe('BookingsService: the lists', () => {
  let bookings: BookingsService;
  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideTestApp({ years: 'backend' }) });
    await startSession({}, me());
    bookings = TestBed.inject(BookingsService);
  });
  afterEach(() => http().verify());

  it('reads one page, with every value of a filter', async () => {
    const reading = bookings.list(
      PRIVATE_ID,
      { year: [2026, 2025], month: [12], accountId: [SAVINGS_ID], goalId: [GOAL_ID], type: 'in' },
      { page: 2, pageSize: 10 },
    );
    const page = { items: some(1), total: 11, page: 2, pageSize: 10 };
    http()
      .expectOne(
        `${URL}?year=2026&year=2025&month=12&accountId=${SAVINGS_ID}&goalId=${GOAL_ID}&type=in&page=2&pageSize=10`,
      )
      .flush(page);
    expect(await reading).toEqual(page);
  });

  it('reads the first entries in one request', async () => {
    const reading = bookings.first(PRIVATE_ID, {}, 30);
    http()
      .expectOne(`${URL}?page=1&pageSize=30`)
      .flush({ items: some(12), total: 12, page: 1, pageSize: 30 });
    const { items, total } = await reading;
    expect([items.length, total]).toEqual([12, 12]);
  });

  it('reads more than 100 entries in parts, until there are enough or no more', async () => {
    const reading = bookings.first(PRIVATE_ID, {}, 250);
    http()
      .expectOne(`${URL}?page=1&pageSize=100`)
      .flush({ items: some(100), total: 150, page: 1, pageSize: 100 });
    await settle();
    // One more was booked meanwhile, so b100 comes a second time.
    http()
      .expectOne(`${URL}?page=2&pageSize=100`)
      .flush({ items: some(52, 100), total: 151, page: 2, pageSize: 100 });
    const { items, total } = await reading;
    expect(total).toBe(151);
    expect(items).toHaveLength(151);
    expect(new Set(items.map(({ id }) => id)).size).toBe(151);
  });

  it('never shows more than was asked for', async () => {
    const reading = bookings.first(PRIVATE_ID, {}, 110);
    http()
      .expectOne(`${URL}?page=1&pageSize=100`)
      .flush({ items: some(100), total: 400, page: 1, pageSize: 100 });
    await settle();
    http()
      .expectOne(`${URL}?page=2&pageSize=100`)
      .flush({ items: some(100, 101), total: 400, page: 2, pageSize: 100 });
    expect((await reading).items).toHaveLength(110);
  });

  it('reads the years that have bookings', async () => {
    const reading = bookings.years(PRIVATE_ID);
    http().expectOne(`${URL}/years`).flush([2026, 2024]);
    expect(await reading).toEqual([2026, 2024]);
  });
});
