import { TestBed } from '@angular/core/testing';
import { ErrorCode, type BookingInfo } from '@fintrack/shared';
import { bookingInfo } from '../../../testing/accounts';
import { PRIVATE_ID } from '../../../testing/households';
import {
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import type { BookingFilter } from '../../core/bookings/bookings.service';
import { BookingListReader, type ListRequest } from './booking-list-reader';

const URL = `/api/households/${PRIVATE_ID}/bookings`;

const some = (count: number, from = 1): BookingInfo[] =>
  Array.from({ length: count }, (_, i) => bookingInfo({ id: `b${from + i}` }));

describe('BookingListReader', () => {
  let reader: BookingListReader;
  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideTestApp() });
    await startSession({}, me());
    reader = TestBed.runInInjectionContext(() => new BookingListReader());
  });
  afterEach(() => http().verify());

  const request = (
    filter: BookingFilter = {},
    page = 1,
    paged = false,
    householdId = PRIVATE_ID,
  ): ListRequest => ({ householdId, filter, page, paged });
  const answer = async (query: string, items: BookingInfo[], total: number) => {
    http().expectOne(`${URL}?${query}`).flush({ items, total, page: 1, pageSize: 10 });
    await settle();
  };
  const shown = () => {
    const state = reader.shown();
    return state && [state.items.map(({ id }) => id).join(' '), state.total, state.page];
  };

  it('reads one page, or everything up to it', async () => {
    void reader.read(request({ type: 'in' }, 2, true));
    expect(reader.busy()).toBe(true);
    await answer('type=in&page=2&pageSize=10', some(2, 11), 12);
    expect(shown()).toEqual(['b11 b12', 12, 2]);
    expect(reader.busy()).toBe(false);

    void reader.read(request({ type: 'in' }, 2));
    await answer('type=in&page=1&pageSize=20', some(12), 12);
    expect(shown()).toEqual([
      some(12)
        .map(({ id }) => id)
        .join(' '),
      12,
      2,
    ]);
  });

  it('shows the last page instead of one that is gone', async () => {
    const reading = reader.read(request({}, 9, true));
    await answer('page=9&pageSize=10', [], 11);
    await answer('page=2&pageSize=10', some(1, 11), 11);
    expect(await reading).toBe('shown');
    expect(shown()).toEqual(['b11', 11, 2]);
  });

  it('keeps the list while another filter loads, and drops an older answer', async () => {
    void reader.read(request());
    await answer('page=1&pageSize=10', some(1), 1);

    const older = reader.read(request({ type: 'in' }));
    const newer = reader.read(request({ type: 'out' }));
    expect(shown()).toEqual(['b1', 1, 1]);
    await answer('type=out&page=1&pageSize=10', some(1, 7), 1);
    expect(await newer).toBe('shown');
    await answer('type=in&page=1&pageSize=10', some(1, 5), 1);
    expect(await older).toBe('outdated');
    expect(shown()).toEqual(['b7', 1, 1]);
    expect(reader.busy()).toBe(false);
  });

  it('never shows the list of another household, or of another filter after a failure', async () => {
    void reader.read(request());
    await answer('page=1&pageSize=10', some(1), 1);
    const failing = reader.read(request({ type: 'in' }));
    failWith(`${URL}?type=in&page=1&pageSize=10`, 500, ErrorCode.INTERNAL_ERROR);
    expect(await failing).toBe('failed');
    expect(reader.shown()).toBeNull();
    expect(reader.error()?.status).toBe(500);

    void reader.read(request());
    expect(reader.error()).toBeNull();
    await answer('page=1&pageSize=10', some(1), 1);
    void reader.read(request({}, 1, false, 'other'));
    expect(reader.shown()).toBeNull();
    http()
      .expectOne('/api/households/other/bookings?page=1&pageSize=10')
      .flush({ items: [], total: 0, page: 1, pageSize: 10 });
    await settle();
  });

  it('keeps the entries when only more of them cannot be read', async () => {
    void reader.read(request());
    await answer('page=1&pageSize=10', some(10), 11);
    void reader.read(request({}, 2));
    failWith(`${URL}?page=1&pageSize=20`, 500, ErrorCode.INTERNAL_ERROR);
    await settle();
    expect(reader.shown()?.items).toHaveLength(10);
    expect(reader.error()?.status).toBe(500);
  });

  it('reads at most 1,000 entries at once, whatever the address says', async () => {
    void reader.read(request({}, 1_000_000));
    for (let page = 1; page <= 10; page++) {
      await answer(`page=${page}&pageSize=100`, some(100, page * 100 - 99), 5_000);
    }
    expect(reader.shown()?.items).toHaveLength(1_000);
    expect(reader.shown()?.page).toBe(100);
  });
});
