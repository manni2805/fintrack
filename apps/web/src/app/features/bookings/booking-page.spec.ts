import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import { GOAL_ID, NOW, bookingInfo, goalInfo } from '../../../testing/accounts';
import { answerBooking, openBooking } from '../../../testing/bookings';
import { rateInfo } from '../../../testing/goals';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerRefresh,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  LEVEL_1,
  answerCsrf,
  choose,
  click,
  failWith,
  http,
  me,
  menuInPlace,
  openSignedIn,
  provideTestApp,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { routes } from '../../app.routes';

const ID = bookingInfo().id;
const URL = `/api/bookings/${ID}`;
const rate = rateInfo();
/** Local times, as the page shows them. */
const created = new Date(2026, 10, 26, 9, 7).toISOString();
const edited = new Date(2026, 11, 1, 18, 30).toISOString();

describe('S05 transaction', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp({ routes }), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  /** Title, subtitle and value of every row. */
  const rows = (root: ParentNode) =>
    [...root.querySelectorAll('pn-list-row')].map((row) =>
      ['.pn-row-title', '.pn-row-sub', '.pn-row-value'].map((part) =>
        textOf(row.querySelector(part)),
      ),
    );
  const head = (root: ParentNode) =>
    [...root.querySelectorAll('.ft-booking-head > p')].map(textOf).join(' ');
  const back = (root: ParentNode) =>
    root.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();

  it('shows a deposit with its goal, date and how it was made', async () => {
    const { root } = await openBooking(bookingInfo({ createdAt: created }));
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Deposit');
    expect(head(root)).toBe('+ €10.00 Deposit');
    expect(rows(root)).toEqual([
      ['Savings goal', 'Urlaub Portugal', ''],
      ['Date', 'Thursday', '26 November'],
      ['Source', '', 'Manual'],
      ['Created', '26 November, 09:07', ''],
    ]);
    expect(textOf(root)).not.toContain('Note');
  });

  it('shows a withdrawal of a repeating goal with the cycle it belongs to', async () => {
    const { root } = await openBooking(
      bookingInfo({ type: 'out', cycleNo: 2, createdAt: created, editedAt: edited }),
      { goal: goalInfo({ repeatRule: { type: 'yearly' }, cycleNo: 3 }) },
    );
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Withdrawal');
    expect(head(root)).toBe('− €10.00 Withdrawal');
    expect(rows(root)[0]).toEqual(['Savings goal · Cycle 2', 'Urlaub Portugal', '']);
    expect(rows(root).at(-1)).toEqual(['Changed', '1 December, 18:30', '']);
  });

  it('names the cycle of a goal that no longer repeats, but had several', async () => {
    const { root } = await openBooking(bookingInfo(), { goal: goalInfo({ cycleNo: 2 }) });
    expect(rows(root)[0]?.[0]).toBe('Savings goal · Cycle 1');
  });

  it('shows the note with its lines', async () => {
    const note = 'Weihnachtsgeld\nvon Oma';
    const { root } = await openBooking(bookingInfo({ note }));
    expect(root.querySelector('.ft-note')?.textContent).toBe(note);
  });

  it('opens the savings goal', async () => {
    const { root } = await openBooking(bookingInfo());
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    root.querySelector<HTMLButtonElement>('button.pn-row')?.click();
    expect(navigate).toHaveBeenCalledWith(`/goals/${GOAL_ID}`);
  });

  describe('of a savings rate', () => {
    const booking = bookingInfo({ source: 'rate', rateId: rate.id });
    const source = (root: ParentNode) => rows(root).find(([title]) => title === 'Source');

    it('names its amount and rhythm', async () => {
      const { root } = await openBooking(booking, { rates: [rateInfo({ id: 'other' }), rate] });
      expect(source(root)).toEqual(['Source', '€45.00 monthly', 'Savings rate']);
    });

    it('says only “Savings rate” when the user cannot see it, or it is deleted', async () => {
      const { root } = await openBooking({ ...booking, rateId: null });
      expect(source(root)).toEqual(['Source', '', 'Savings rate']);
    });

    it('says only “Savings rate” when the booking has moved to another goal', async () => {
      const { root } = await openBooking(booking, { rates: [] });
      expect(source(root)).toEqual(['Source', '', 'Savings rate']);
    });
  });

  describe('in a shared household', () => {
    const shared = bookingInfo({ householdId: SHARED_ID, createdAt: created });
    const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], SHARED_ID);
    const maker = (root: ParentNode) => rows(root).find(([title]) => title === 'Created');

    it('says who made it', async () => {
      const { root } = await openBooking({ ...shared, createdByName: 'Anna' }, {}, user);
      expect(maker(root)).toEqual(['Created', '26 November, 09:07', 'by Anna']);
    });

    it('says when that person has deleted the account', async () => {
      const { root } = await openBooking({ ...shared, createdByName: null }, {}, user);
      expect(maker(root)?.[2]).toBe('Deleted user');
    });
  });

  describe('More actions', () => {
    const more = (root: ParentNode) =>
      root.querySelector<HTMLButtonElement>('button[aria-label="More actions"]');
    const items = () => [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    const sheet = () =>
      document.body.querySelector<HTMLElement>('.pn-layer:not([inert]) .pn-sheet')!;

    it('is missing for a member who may only view', async () => {
      const viewer = sharedSummary({ role: 'member', canEdit: false });
      const user = withHouseholds(me({}, 'en'), [viewer], SHARED_ID);
      const { root } = await openBooking(bookingInfo({ householdId: SHARED_ID }), {}, user);
      expect(more(root)).toBeNull();
      expect(menuInPlace(root)).toBeNull();
    });

    it('is disabled offline, where the banner says why', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const { root, refresh } = await openBooking(bookingInfo());
      more(root)?.click();
      await refresh();
      expect(items().map((item) => [textOf(item), item.disabled])).toEqual([
        ['Edit', true],
        ['Delete', true],
      ]);
      expect(textOf(root.querySelector('pn-banner'))).toContain('You can make changes again');
    });

    it('edits the booking (B05); the page follows, also into another goal', async () => {
      const booking = bookingInfo({ source: 'rate', rateId: rate.id });
      const { root, refresh } = await openBooking(booking, { rates: [rate] });
      more(root)?.click();
      await refresh();
      items()
        .find((item) => textOf(item) === 'Edit')
        ?.click();
      await refresh();
      const car = goalInfo({ id: 'car', name: 'Auto' });
      http().expectOne(`/api/households/${PRIVATE_ID}/goals`).flush([goalInfo(), car]);
      http().expectOne(URL).flush(booking);
      await refresh();
      expect(textOf(sheet())).toContain('From savings rate €45.00 monthly');
      choose(sheet(), 'Savings goal', 'Auto');
      typeInto(sheet(), 'amount', '20');
      await refresh();
      click(sheet(), 'Save changes');
      await answerCsrf();
      const request = http().expectOne({ method: 'PATCH', url: URL });
      expect(request.request.body).toEqual({ goalId: 'car', amountCents: 2_000 });
      request.flush({
        booking: { ...booking, goalId: 'car', amountCents: 2_000, editedAt: edited },
        goals: [car, goalInfo()],
        events: [],
      });
      await refresh();
      expect(head(root)).toBe('+ €20.00 Deposit');
      expect(rows(root)[0]).toEqual(['Savings goal', 'Auto', '']);
      expect(rows(root).at(-1)).toEqual(['Changed', '1 December, 18:30', '']);
    });
  });

  it('does not exist when the API answers 404, and leads back to the goals', async () => {
    const { root, refresh } = await openSignedIn(`/transactions/${ID}`);
    expect(menuInPlace(root)).toBeNull();
    failWith(URL, 404, ErrorCode.NOT_FOUND);
    await answerRefresh(me({}, 'en'));
    await refresh();
    expect(menuInPlace(root)).toBeNull();
    expect(textOf(root)).toContain('Not found');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    back(root);
    expect(navigate).toHaveBeenCalledWith('/goals');
  });

  it('leads a direct visit back to its goal', async () => {
    const { root } = await openBooking(bookingInfo());
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    back(root);
    expect(navigate).toHaveBeenCalledWith(`/goals/${GOAL_ID}`);
  });

  it('goes to the goals when the user switches to another household', async () => {
    const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], PRIVATE_ID);
    const { refresh } = await openBooking(bookingInfo(), {}, user);
    TestBed.inject(SessionService).updatePreferences({
      ...me().preferences,
      activeHouseholdId: SHARED_ID,
    });
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/goals');
    http().expectOne(`/api/households/${SHARED_ID}/goals`).flush([]);
  });

  it('keeps what it shows when a later read fails', async () => {
    const { root, refresh } = await openBooking(bookingInfo());
    expect(head(root)).toContain('€10.00');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await refresh();
    expect(head(root)).toContain('€10.00');
    expect(textOf(root)).toContain('You are offline');
  });

  it('can be read again after an error', async () => {
    const { root, refresh } = await openSignedIn(`/transactions/${ID}`);
    failWith(URL, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    [...root.querySelectorAll('button')].find((b) => textOf(b) === 'Retry')?.click();
    await answerBooking(bookingInfo());
    await refresh();
    expect(head(root)).toBe('+ €10.00 Deposit');
  });

  it('belongs to the tab of the savings goals', async () => {
    const { root } = await openBooking(bookingInfo());
    expect(textOf(root.querySelector('[aria-current="page"]'))).toContain('Savings goals');
  });
});
