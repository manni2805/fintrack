import { TestBed } from '@angular/core/testing';
import {
  type BookingCreateRequest,
  type BookingInfo,
  type BookingWriteResponse,
  type GoalInfo,
} from '@fintrack/shared';
import { GOAL_ID, bookingInfo, goalInfo } from '../../../testing/accounts';
import { PRIVATE_ID } from '../../../testing/households';
import { answerCsrf, http, me, provideTestApp, startSession } from '../../../testing/test-app';
import { GoalsService } from '../goals/goals.service';
import { BookingsService, newestBookings } from './bookings.service';

const POST = { method: 'POST', url: `/api/households/${PRIVATE_ID}/bookings` };

describe('BookingsService', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => http().verify());

  /** Books `request` for a goal known as `before`; the API answers with the goal as `after`. */
  async function book(
    request: Partial<BookingCreateRequest>,
    before: GoalInfo,
    after: Partial<GoalInfo>,
    answer: Partial<BookingWriteResponse> = {},
  ) {
    const body: BookingCreateRequest = {
      id: 'b1',
      goalId: GOAL_ID,
      type: 'in',
      amountCents: 1_000,
      bookingDate: '2026-12-15',
      note: null,
      ...request,
    };
    await startSession({}, me());
    const loading = TestBed.inject(GoalsService).load();
    http()
      .expectOne(`/api/households/${PRIVATE_ID}/goals`)
      .flush([before, goalInfo({ id: 'other', name: 'Auto' })]);
    await loading;
    const saved = TestBed.inject(BookingsService).create(PRIVATE_ID, body, before);
    await answerCsrf();
    const post = http().expectOne(POST);
    expect(post.request.body).toEqual(body);
    post.flush({
      booking: bookingInfo({ ...body, note: null, cycleNo: before.cycleNo }),
      goals: [{ ...before, ...after }],
      events: [],
      ...answer,
    });
    return saved;
  }

  it('puts the goals of the answer into the list', async () => {
    const before = goalInfo({ savedCents: 5_000 });
    const events = [{ type: 'goalReached' as const, goalId: GOAL_ID, cycleNo: 1 }];
    const answer = await book({}, before, { savedCents: 6_000 }, { events });
    expect(answer.events).toEqual(events);
    expect(
      TestBed.inject(GoalsService)
        .list()
        ?.map(({ name, savedCents }) => [name, savedCents]),
    ).toEqual([
      ['Auto', 163_000],
      ['Urlaub Portugal', 6_000],
    ]);
  });

  // A repeated request answers without events (ADR 0017), though the first one may have had some.
  describe('works out what a repeated request does not say', () => {
    const open = goalInfo({ savedCents: 9_000, targetCents: 10_000 });
    const yearly = goalInfo({ savedCents: 1_000, repeatRule: { type: 'yearly' }, cycleNo: 2 });
    const restarted = { savedCents: 0, cycleNo: 3 };

    it.each<
      [string, GoalInfo, Partial<BookingCreateRequest>, Partial<GoalInfo>, string | undefined]
    >([
      ['this deposit reached the goal', open, {}, { savedCents: 10_000 }, 'goalReached'],
      ['the goal is not reached', open, { amountCents: 999 }, { savedCents: 9_999 }, undefined],
      [
        'the goal was reached before',
        { ...open, savedCents: 10_000 },
        {},
        { savedCents: 11_000 },
        undefined,
      ],
      ['others deposited meanwhile', open, {}, { savedCents: 10_500 }, undefined],
      [
        'the target was changed meanwhile',
        open,
        { amountCents: 500 },
        { savedCents: 9_500, targetCents: 9_500 },
        undefined,
      ],
      ['this payout ended the cycle', yearly, { type: 'out' }, restarted, 'cycleRestarted'],
      [
        'the goal does not repeat',
        { ...yearly, repeatRule: { type: 'none' } },
        { type: 'out' },
        { savedCents: 0 },
        undefined,
      ],
      [
        'another payout ended the cycle',
        yearly,
        { type: 'out', amountCents: 500 },
        restarted,
        undefined,
      ],
    ])('%s', async (_, before, request, after, event) => {
      const answer = await book(request, before, after);
      expect(answer.events.map(({ type }) => type)).toEqual(event ? [event] : []);
      if (event) {
        expect(answer.events[0]).toMatchObject({
          goalId: GOAL_ID,
          cycleNo: after.cycleNo ?? before.cycleNo,
        });
      }
    });
  });

  describe('one booking (S05, B05)', () => {
    const BOOKING = '0193c000-0000-7000-8000-0000000000b1';
    const url = `/api/bookings/${BOOKING}`;
    const portugal = goalInfo({ savedCents: 9_000, targetCents: 10_000 });
    const car = goalInfo({ id: 'car', name: 'Auto', savedCents: 5_000, targetCents: 8_000 });

    async function start(goals = [portugal, car]) {
      await startSession({}, me());
      const list = TestBed.inject(GoalsService);
      const loading = list.load();
      http().expectOne(`/api/households/${PRIVATE_ID}/goals`).flush(goals);
      await loading;
      return {
        bookings: TestBed.inject(BookingsService),
        saved: () => Object.fromEntries((list.list() ?? []).map((g) => [g.name, g.savedCents])),
      };
    }

    it('is read by its id, which comes from the address bar', async () => {
      const { bookings } = await start();
      const reading = bookings.get('../me');
      http().expectOne('/api/bookings/..%2Fme').flush(bookingInfo());
      expect((await reading).id).toBe(BOOKING);
    });

    it('sends only what is to change; both goals follow when it moves', async () => {
      const { bookings, saved } = await start();
      const updating = bookings.update(bookingInfo(), { goalId: 'car' }, [portugal, car]);
      await answerCsrf();
      const patch = http().expectOne({ method: 'PATCH', url });
      expect(patch.request.body).toEqual({ goalId: 'car' });
      patch.flush({
        booking: bookingInfo({ goalId: 'car' }),
        goals: [
          { ...car, savedCents: 6_000 },
          { ...portugal, savedCents: 8_000 },
        ],
        events: [],
      });
      expect((await updating).events).toEqual([]);
      expect(saved()).toEqual({ Auto: 6_000, 'Urlaub Portugal': 8_000 });
    });

    it('is deleted, and the goal follows', async () => {
      const { bookings, saved } = await start();
      const removing = bookings.remove(BOOKING);
      await answerCsrf();
      http()
        .expectOne({ method: 'DELETE', url })
        .flush({ goals: [{ ...portugal, savedCents: 8_000 }], events: [] });
      await removing;
      expect(saved()['Urlaub Portugal']).toBe(8_000);
    });

    it('comes back; the goal and the open page follow', async () => {
      const { bookings, saved } = await start();
      const restored: string[] = [];
      bookings.restored.subscribe(({ booking }) => restored.push(booking.id));
      const restoring = bookings.restore(BOOKING);
      await answerCsrf();
      http()
        .expectOne({ method: 'POST', url: `${url}/restore` })
        .flush({
          booking: bookingInfo(),
          goals: [{ ...portugal, savedCents: 9_500 }],
          events: [],
        });
      await restoring;
      expect(saved()['Urlaub Portugal']).toBe(9_500);
      expect(restored).toEqual([BOOKING]);
    });

    // The answer to the first try got lost; the second one has no events (ADR 0017).
    describe('works out what a repeated edit does not say', () => {
      const yearly = goalInfo({ savedCents: 1_000, repeatRule: { type: 'yearly' }, cycleNo: 2 });
      const restarted = { ...yearly, savedCents: 0, cycleNo: 3 };
      const deposit = bookingInfo();
      const payout = bookingInfo({ type: 'out', amountCents: 500, cycleNo: 2 });

      it.each<[string, BookingInfo, BookingInfo, GoalInfo[], GoalInfo[], string[]]>([
        [
          'a higher deposit reached the goal',
          deposit,
          { ...deposit, amountCents: 2_000 },
          [portugal],
          [{ ...portugal, savedCents: 10_000 }],
          [`goalReached ${GOAL_ID}`],
        ],
        [
          'the goal is not reached',
          deposit,
          { ...deposit, amountCents: 1_999 },
          [portugal],
          [{ ...portugal, savedCents: 9_999 }],
          [],
        ],
        [
          'others deposited meanwhile',
          deposit,
          { ...deposit, amountCents: 2_000 },
          [portugal],
          [{ ...portugal, savedCents: 10_100 }],
          [],
        ],
        [
          'the goal it moved to is reached',
          { ...deposit, amountCents: 3_000 },
          { ...deposit, amountCents: 3_000, goalId: 'car' },
          [portugal, car],
          [
            { ...car, savedCents: 8_000 },
            { ...portugal, savedCents: 6_000 },
          ],
          ['goalReached car'],
        ],
        [
          'the goal that lost a withdrawal is reached',
          { ...payout, amountCents: 1_000, cycleNo: 1 },
          { ...payout, amountCents: 1_000, goalId: 'car', cycleNo: 1 },
          [portugal, car],
          [
            { ...car, savedCents: 4_000 },
            { ...portugal, savedCents: 10_000 },
          ],
          [`goalReached ${GOAL_ID}`],
        ],
        [
          'a higher payout ended the cycle',
          payout,
          { ...payout, amountCents: 1_500 },
          [yearly],
          [restarted],
          [`cycleRestarted ${GOAL_ID}`],
        ],
        [
          'another payout ended the cycle',
          payout,
          { ...payout, amountCents: 700 },
          [yearly],
          [restarted],
          [],
        ],
      ])('%s', async (_, booking, after, before, goals, events) => {
        const { bookings } = await start(before);
        const updating = bookings.update(booking, { amountCents: after.amountCents }, before);
        await answerCsrf();
        http().expectOne({ method: 'PATCH', url }).flush({ booking: after, goals, events: [] });
        expect((await updating).events.map(({ type, goalId }) => `${type} ${goalId}`)).toEqual(
          events,
        );
      });
    });
  });

  describe('export (B11)', () => {
    const EXPORT = `/api/households/${PRIVATE_ID}/bookings/export`;
    const service = () => TestBed.inject(BookingsService);
    const filter = { year: [2026], month: [11, 12], goalId: [GOAL_ID], type: 'in' as const };

    it('counts the bookings of a filter with one entry of the list', async () => {
      const counting = service().count(PRIVATE_ID, filter);
      const request = http().expectOne(
        ({ url }) => url === `/api/households/${PRIVATE_ID}/bookings`,
      );
      expect(request.request.params.toString()).toBe(
        `year=2026&month=11&month=12&goalId=${GOAL_ID}&type=in&page=1&pageSize=1`,
      );
      request.flush({ items: [bookingInfo()], total: 37, page: 1, pageSize: 1 });
      await expect(counting).resolves.toBe(37);
    });

    it('asks for the file with the filter, the format and the language', async () => {
      const file = service().exportFile(PRIVATE_ID, filter, 'csv', 'de');
      const request = http().expectOne(({ url }) => url === EXPORT);
      expect(request.request.method).toBe('GET');
      expect(request.request.responseType).toBe('blob');
      expect(request.request.withCredentials).toBe(true);
      expect(request.request.params.toString()).toBe(
        `year=2026&month=11&month=12&goalId=${GOAL_ID}&type=in&format=csv&lang=de`,
      );
      request.flush(new Blob(['a;b'], { type: 'text/csv' }), {
        headers: {
          'Content-Disposition':
            'attachment; filename="fintrack-transactions-2026.csv"; filename*=UTF-8\'\'fintrack-transactions-2026.csv',
        },
      });
      const result = await file;
      expect(result.name).toBe('fintrack-transactions-2026.csv');
      expect(result.type).toBe('text/csv');
      expect(await result.text()).toBe('a;b');
    });

    it.each([
      ['attachment; filename="fintrack-transactions-all.pdf"', 'fintrack-transactions-all.pdf'],
      [
        "attachment; filename*=UTF-8''fintrack-transactions-2026-12.pdf",
        'fintrack-transactions-2026-12.pdf',
      ],
      ['attachment', 'fintrack-transactions.pdf'],
      [null, 'fintrack-transactions.pdf'],
    ])('names the file after %s', async (disposition, name) => {
      const file = service().exportFile(PRIVATE_ID, {}, 'pdf', 'en');
      const request = http().expectOne(({ url }) => url === EXPORT);
      expect(request.request.params.toString()).toBe('format=pdf&lang=en');
      request.flush(new Blob(['%PDF']), {
        headers: disposition === null ? {} : { 'Content-Disposition': disposition },
      });
      const result = await file;
      expect(result.name).toBe(name);
      expect(result.type).toBe('application/pdf');
    });
  });

  describe('newestBookings', () => {
    const on = (id: string, bookingDate: string, more: Partial<BookingInfo> = {}) =>
      bookingInfo({ id, bookingDate, ...more });
    const ids = (bookings: BookingInfo[]) => bookings.map(({ id }) => id);

    it('puts a booking where its date belongs, a later one of the same day first', () => {
      const shown = [on('c', '2026-12-10'), on('a', '2026-11-01')];
      const added = on('b', '2026-12-10', { createdAt: '2026-12-15T10:00:00.000Z' });
      expect(ids(newestBookings(shown, added, goalInfo()))).toEqual(['b', 'c', 'a']);
      expect(ids(newestBookings(shown, on('d', '2026-10-01'), goalInfo()))).toEqual([
        'c',
        'a',
        'd',
      ]);
    });

    it('keeps five, each once', () => {
      const shown = ['5', '4', '3', '2', '1'].map((day) => on(day, `2026-12-0${day}`));
      expect(ids(newestBookings(shown, on('6', '2026-12-06'), goalInfo()))).toEqual([
        '6',
        '5',
        '4',
        '3',
        '2',
      ]);
      expect(ids(newestBookings(shown, on('3', '2026-12-03'), goalInfo()))).toHaveLength(5);
    });

    it('has none of a cycle that has ended', () => {
      const payout = on('b', '2026-12-15', { type: 'out' });
      expect(newestBookings([on('a', '2026-12-01')], payout, goalInfo({ cycleNo: 2 }))).toEqual([]);
    });
  });
});
