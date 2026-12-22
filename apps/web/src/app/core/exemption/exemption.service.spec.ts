import { TestBed } from '@angular/core/testing';
import {
  ErrorCode,
  type ExemptionOrderInfo,
  type ExemptionYearDetail,
  type ExemptionYearInfo,
} from '@fintrack/shared';
import {
  ALLOWANCES,
  ALLOWANCES_URL,
  PERSONS_URL,
  SHARED_YEARS_URL,
  YEARS_URL,
  alex,
  mia,
  orderInfo,
  sam,
  sharedBy,
  summaryOf,
  withOrders,
  yearInfo,
  yearUrl,
} from '../../../testing/exemption';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerRefresh,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  answerCsrf,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { SessionService } from '../auth/session.service';
import { ExemptionService } from './exemption.service';

const YEAR = withOrders(yearInfo(2026), [orderInfo()]);

describe('ExemptionService', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => http().verify());

  const service = () => TestBed.inject(ExemptionService);
  const switchTo = (activeHouseholdId: string) =>
    TestBed.inject(SessionService).updatePreferences({ ...me().preferences, activeHouseholdId });

  const answerLists = (years: ExemptionYearInfo[]) => {
    http().expectOne(PERSONS_URL).flush([alex, sam]);
    http().expectOne(YEARS_URL).flush(years);
  };

  /** Signs in with the persons and years of the private household loaded. */
  async function loaded(user = me()): Promise<ExemptionService> {
    await startSession({}, user);
    const loading = service().load();
    http().expectOne(PERSONS_URL).flush([alex, sam]);
    http()
      .expectOne(YEARS_URL)
      .flush([summaryOf(YEAR)]);
    await loading;
    return service();
  }

  it('reads the persons and the years of the private household', async () => {
    const exemption = await loaded();
    expect(exemption.available()).toBe(true);
    expect(exemption.persons()).toEqual([alex, sam]);
    expect(exemption.years()).toEqual([summaryOf(YEAR)]);
    expect(exemption.error()).toBeNull();
  });

  it('asks for nothing in a shared household that has it switched off', async () => {
    const off = { shareExemption: false };
    await startSession({}, withHouseholds(me(), [sharedSummary()], SHARED_ID, off));
    await service().load();
    expect(service().available()).toBe(false);
    expect(service().canChange()).toBe(false);
    expect(service().persons()).toBeNull();
    expect(service().error()?.status).toBe(404);
  });

  it('says what went wrong when one of the two cannot be read', async () => {
    await startSession({}, me());
    const loading = service().load();
    http().expectOne(PERSONS_URL).flush([alex]);
    failWith(YEARS_URL, 500, ErrorCode.INTERNAL_ERROR);
    await loading;
    expect(service().years()).toBeNull();
    expect(service().error()?.status).toBe(500);
  });

  describe('a year with its orders', () => {
    it('is kept once it was read', async () => {
      const exemption = await loaded();
      expect(exemption.year(YEAR.id)).toBeNull();
      const reading = exemption.loadYear(YEAR.id);
      http().expectOne(yearUrl(YEAR.id)).flush(YEAR);
      await reading;
      expect(exemption.year(YEAR.id)).toEqual(YEAR);
    });

    it('keeps the last answer when reading it again fails', async () => {
      const exemption = await loaded();
      const reading = exemption.loadYear(YEAR.id);
      http().expectOne(yearUrl(YEAR.id)).flush(YEAR);
      await reading;
      const again = exemption.loadYear(YEAR.id);
      failWith(yearUrl(YEAR.id), 500, ErrorCode.INTERNAL_ERROR);
      await again;
      expect(exemption.yearError(YEAR.id)?.status).toBe(500);
      expect(exemption.year(YEAR.id)).toEqual(YEAR);
      const retry = exemption.loadYear(YEAR.id);
      expect(exemption.yearError(YEAR.id)).toBeNull();
      http().expectOne(yearUrl(YEAR.id)).flush(YEAR);
      await retry;
    });

    it('brings its sums into the list when they have changed', async () => {
      const exemption = await loaded();
      const changed = withOrders(yearInfo(2026), [orderInfo({ amountCents: 70_000 })]);
      const reading = exemption.loadYear(YEAR.id);
      http().expectOne(yearUrl(YEAR.id)).flush(changed);
      await reading;
      expect(exemption.years()).toEqual([summaryOf(changed)]);
    });

    it('reads the lists again when it was deleted meanwhile (404)', async () => {
      const exemption = await loaded();
      const reading = exemption.loadYear(YEAR.id);
      failWith(yearUrl(YEAR.id), 404, ErrorCode.NOT_FOUND);
      await answerRefresh(me(), [privateSummary()]);
      answerLists([]);
      await reading;
      expect(exemption.years()).toEqual([]);
    });

    it('is not shown in another household, also when the answer comes after the switch', async () => {
      const exemption = await loaded(withHouseholds(me(), [privateSummary(), sharedSummary()]));
      const reading = exemption.loadYear(YEAR.id);
      switchTo(SHARED_ID);
      http().expectOne(yearUrl(YEAR.id)).flush(YEAR);
      await reading;
      expect(exemption.year(YEAR.id)).toBeNull();
      expect(exemption.years()).toBeNull();
      expect(exemption.persons()).toBeNull();
    });

    it('is forgotten when the session ends, with the persons and the years', async () => {
      const exemption = await loaded();
      const reading = exemption.loadYear(YEAR.id);
      http().expectOne(yearUrl(YEAR.id)).flush(YEAR);
      await reading;
      const session = TestBed.inject(SessionService);
      session.endLocally();
      const signedInAgain = session.refresh();
      http().expectOne('/api/auth/me').flush(me());
      await signedInAgain;
      expect(exemption.available()).toBe(true);
      expect(exemption.year(YEAR.id)).toBeNull();
      expect(exemption.years()).toBeNull();
      expect(exemption.persons()).toBeNull();
    });
  });

  describe('in a shared household', () => {
    const HOUSEHOLDS = [privateSummary(), sharedSummary()];
    const theirs = sharedBy('Kim', YEAR);

    async function shared(years: ExemptionYearInfo[]): Promise<ExemptionService> {
      await startSession({}, withHouseholds(me(), HOUSEHOLDS, SHARED_ID));
      const loading = service().load();
      http().expectOne(SHARED_YEARS_URL).flush(years);
      await loading;
      return service();
    }
    async function read(exemption: ExemptionService, year: ExemptionYearDetail) {
      const reading = exemption.loadYear(year.id);
      http().expectOne(yearUrl(year.id)).flush(year);
      await reading;
      return exemption.year(year.id);
    }

    it('reads the years that are shared into it, but no persons, and changes nothing', async () => {
      const exemption = await shared([summaryOf(theirs)]);
      expect(exemption.available()).toBe(true);
      expect(exemption.canChange()).toBe(false);
      expect(exemption.years()).toEqual([summaryOf(theirs)]);
      expect(exemption.persons()).toBeNull();
      expect(exemption.error()).toBeNull();
    });

    it('keeps a year of another household with its orders, and its new sums in the list', async () => {
      const exemption = await shared([summaryOf(theirs)]);
      const changed = sharedBy('Kim', withOrders(yearInfo(2026), []));
      expect(await read(exemption, changed)).toEqual(changed);
      expect(exemption.years()).toEqual([summaryOf(changed)]);
    });

    it('does not keep a year that is not shared into it, not even the user’s own', async () => {
      const exemption = await shared([]);
      expect(await read(exemption, YEAR)).toBeNull();
      expect(exemption.years()).toEqual([]);
    });

    it('forgets a year whose share has ended (404)', async () => {
      const exemption = await shared([summaryOf(theirs)]);
      await read(exemption, theirs);
      const again = exemption.loadYear(theirs.id);
      failWith(yearUrl(theirs.id), 404, ErrorCode.NOT_FOUND);
      await answerRefresh(withHouseholds(me(), HOUSEHOLDS, SHARED_ID));
      http().expectOne(SHARED_YEARS_URL).flush([]);
      await again;
      expect(exemption.year(theirs.id)).toBeNull();
      expect(exemption.years()).toEqual([]);
    });

    it('does not show it in the private household, whose own years can be changed', async () => {
      const exemption = await shared([summaryOf(YEAR)]);
      expect(await read(exemption, YEAR)).toEqual(YEAR);
      const session = TestBed.inject(SessionService).refresh();
      http()
        .expectOne('/api/auth/me')
        .flush(withHouseholds(me(), HOUSEHOLDS, PRIVATE_ID));
      await session;
      expect(exemption.year(YEAR.id)).toBeNull();
      expect(exemption.canChange()).toBe(true);
    });
  });

  describe('the household that shows a year', () => {
    const THIRD_ID = '66666666-6666-4666-8666-666666666666';
    const HOUSEHOLDS = [
      privateSummary(),
      sharedSummary(),
      sharedSummary({ id: THIRD_ID, name: 'WG' }),
    ];
    const THIRD_YEARS_URL = `/api/households/${THIRD_ID}/exemption-years`;
    const theirs = sharedBy('Kim', YEAR);
    const start = (active: string) => startSession({}, withHouseholds(me(), HOUSEHOLDS, active));

    it('is the private one for the user’s own', async () => {
      await start(PRIVATE_ID);
      expect(await service().householdShowing(YEAR)).toBe(PRIVATE_ID);
    });

    it('is the active one when it is shared there, also for the user’s own', async () => {
      await start(SHARED_ID);
      const looking = service().householdShowing(YEAR);
      http()
        .expectOne(SHARED_YEARS_URL)
        .flush([summaryOf(YEAR)]);
      expect(await looking).toBe(SHARED_ID);
    });

    it('is the private one for the user’s own that is not shared in the active one', async () => {
      await start(SHARED_ID);
      const looking = service().householdShowing(YEAR);
      http().expectOne(SHARED_YEARS_URL).flush([]);
      expect(await looking).toBe(PRIVATE_ID);
    });

    it('is another one of the user’s where it is shared; one that hides the area is no error', async () => {
      await start(PRIVATE_ID);
      const looking = service().householdShowing(theirs);
      failWith(SHARED_YEARS_URL, 404, ErrorCode.NOT_FOUND);
      await settle();
      http()
        .expectOne(THIRD_YEARS_URL)
        .flush([summaryOf(theirs)]);
      expect(await looking).toBe(THIRD_ID);
    });

    it('is none when it is shared nowhere', async () => {
      await start(PRIVATE_ID);
      const looking = service().householdShowing(theirs);
      http().expectOne(SHARED_YEARS_URL).flush([]);
      await settle();
      http().expectOne(THIRD_YEARS_URL).flush([]);
      expect(await looking).toBeNull();
    });

    it('is unknown when a list cannot be read', async () => {
      await start(SHARED_ID);
      const looking = service().householdShowing(theirs);
      const failed = expect(looking).rejects.toMatchObject({ status: 500 });
      failWith(SHARED_YEARS_URL, 500, ErrorCode.INTERNAL_ERROR);
      await failed;
    });
  });

  describe('writing years', () => {
    const id = '0193c000-0000-7000-8000-0000000000f1';
    const body = { id, taxYear: 2026, personIds: [alex.id] };
    const POST = { method: 'POST', url: YEARS_URL };
    const lastYear = withOrders(yearInfo(2025), [orderInfo()]);

    /** Signs in with these years. */
    async function withYears(...years: ExemptionYearInfo[]) {
      await startSession({}, me());
      const loading = service().load();
      answerLists(years);
      await loading;
      return service();
    }

    it('starts a year and shows it at once', async () => {
      const exemption = await withYears();
      const starting = exemption.startYear(PRIVATE_ID, body);
      await answerCsrf();
      const request = http().expectOne(POST);
      expect(request.request.body).toEqual(body);
      const started = withOrders(yearInfo(2026), []);
      request.flush(started);
      expect(await starting).toMatchObject({ id: started.id });
      expect(exemption.year(started.id)).toEqual(started);
      expect(exemption.years()).toEqual([summaryOf(started)]);
    });

    it.each([ErrorCode.EXEMPTION_YEAR_EXISTS, ErrorCode.ID_CONFLICT])(
      'takes the year of these persons that is there already (%s)',
      async (code) => {
        const exemption = await withYears();
        const starting = exemption.startYear(PRIVATE_ID, body);
        await answerCsrf();
        failWith(POST, 409, code);
        await settle();
        answerLists([yearInfo(2026)]);
        expect(await starting).toEqual(yearInfo(2026));
      },
    );

    it('does not take a year that a person has with somebody else', async () => {
      const exemption = await withYears();
      const starting = exemption.startYear(PRIVATE_ID, body);
      const refused = expect(starting).rejects.toMatchObject({ code: 'EXEMPTION_YEAR_EXISTS' });
      await answerCsrf();
      failWith(POST, 409, ErrorCode.EXEMPTION_YEAR_EXISTS);
      await settle();
      answerLists([yearInfo(2026, [alex, sam])]);
      await refused;
      expect(exemption.yearWith(alex.id, 2026)?.holder.assessment).toBe('joint');
    });

    it('changes whose year it is', async () => {
      const exemption = await loaded();
      const assessing = exemption.assess(YEAR.id, [alex.id, sam.id]);
      await answerCsrf();
      const request = http().expectOne({ method: 'PATCH', url: yearUrl(YEAR.id) });
      expect(request.request.body).toEqual({ personIds: [alex.id, sam.id] });
      const joint = { ...withOrders(yearInfo(2026, [alex, sam]), YEAR.orders), id: YEAR.id };
      request.flush(joint);
      await assessing;
      expect(exemption.year(YEAR.id)).toEqual(joint);
      expect(exemption.years()).toEqual([summaryOf(joint)]);
    });

    it('takes the orders over into the next year, without a body', async () => {
      const exemption = await withYears(summaryOf(lastYear));
      const taking = exemption.takeOver(lastYear.id);
      await answerCsrf();
      const request = http().expectOne({
        method: 'POST',
        url: `${yearUrl(lastYear.id)}/rollover`,
      });
      expect(request.request.body).toBeNull();
      request.flush(YEAR);
      await taking;
      expect(exemption.year(YEAR.id)).toEqual(YEAR);
      expect(exemption.years()).toEqual([summaryOf(lastYear), summaryOf(YEAR)]);
    });

    it.each([204, 404])('deletes a year, also one that is gone already (%i)', async (status) => {
      const exemption = await withYears(yearInfo(2026));
      const deleting = exemption.removeYear(YEAR.id);
      await answerCsrf();
      const url = { method: 'DELETE', url: yearUrl(YEAR.id) };
      if (status === 404) failWith(url, 404, ErrorCode.NOT_FOUND);
      else http().expectOne(url).flush(null, { status, statusText: 'No Content' });
      await deleting;
      expect(exemption.years()).toEqual([]);
    });

    it('does not keep a year that was read before a change', async () => {
      const exemption = await loaded();
      const reading = exemption.loadYear(YEAR.id);
      const early = http().expectOne(yearUrl(YEAR.id));
      const assessing = exemption.assess(YEAR.id, [alex.id, sam.id]);
      await answerCsrf();
      const joint = { ...withOrders(yearInfo(2026, [alex, sam]), YEAR.orders), id: YEAR.id };
      http()
        .expectOne({ method: 'PATCH', url: yearUrl(YEAR.id) })
        .flush(joint);
      await assessing;
      early.flush(YEAR);
      await settle();
      http().expectOne(yearUrl(YEAR.id)).flush(joint);
      await reading;
      expect(exemption.year(YEAR.id)).toEqual(joint);
    });
  });

  describe('writing orders', () => {
    const [ing] = YEAR.orders as [ExemptionOrderInfo];
    const added = orderInfo({ bankKey: 'dkb', amountCents: 10_000 });
    const one = (id: string) => `/api/exemption-orders/${id}`;
    /** The API answers the order; the year with its new sums is read after it. */
    const answerYear = async (orders: ExemptionOrderInfo[]) => {
      await settle();
      http()
        .expectOne(yearUrl(YEAR.id))
        .flush(withOrders(yearInfo(2026), orders));
    };
    const expectOrders = (exemption: ExemptionService, orders: ExemptionOrderInfo[]) => {
      const year = withOrders(yearInfo(2026), orders);
      expect(exemption.year(YEAR.id)).toEqual(year);
      expect(exemption.years()).toEqual([summaryOf(year)]);
    };

    it('adds one', async () => {
      const exemption = await loaded();
      const body = { id: added.id, bankKey: 'dkb' as const, bankName: null, amountCents: 10_000 };
      const adding = exemption.addOrder(YEAR.id, body);
      await answerCsrf();
      const request = http().expectOne({ method: 'POST', url: `${yearUrl(YEAR.id)}/orders` });
      expect(request.request.body).toEqual(body);
      request.flush(added);
      await answerYear([ing, added]);
      expect(await adding).toEqual(added);
      expectOrders(exemption, [ing, added]);
    });

    it('changes one', async () => {
      const exemption = await loaded();
      const changing = exemption.updateOrder(ing, { amountCents: 60_000 });
      await answerCsrf();
      const request = http().expectOne({ method: 'PATCH', url: one(ing.id) });
      expect(request.request.body).toEqual({ amountCents: 60_000 });
      const changed = { ...ing, amountCents: 60_000 };
      request.flush(changed);
      await answerYear([changed]);
      await changing;
      expectOrders(exemption, [changed]);
    });

    it('deletes one', async () => {
      const exemption = await loaded();
      const deleting = exemption.removeOrder(ing);
      await answerCsrf();
      http()
        .expectOne({ method: 'DELETE', url: one(ing.id) })
        .flush(null);
      await answerYear([]);
      await deleting;
      expectOrders(exemption, []);
    });

    it('is done also when the year cannot be read after it, which is kept as an error', async () => {
      const exemption = await loaded();
      const deleting = exemption.removeOrder(ing);
      await answerCsrf();
      http()
        .expectOne({ method: 'DELETE', url: one(ing.id) })
        .flush(null);
      await settle();
      failWith(yearUrl(YEAR.id), 500, ErrorCode.INTERNAL_ERROR);
      await deleting;
      expect(exemption.yearError(YEAR.id)?.status).toBe(500);
    });
  });

  it('knows the banks of the user, or none when they cannot be read', async () => {
    const exemption = await loaded();
    const url = `/api/households/${PRIVATE_ID}/exemption-banks`;
    const reading = exemption.ownBanks(PRIVATE_ID);
    http()
      .expectOne(url)
      .flush({ bankKeys: ['ing'] });
    expect(await reading).toEqual(['ing']);
    const failing = exemption.ownBanks(PRIVATE_ID);
    failWith(url, 500, ErrorCode.INTERNAL_ERROR);
    expect(await failing).toEqual([]);
  });

  it('reads the allowances once and works without them', async () => {
    const exemption = await loaded();
    const failing = exemption.loadAllowances();
    failWith(ALLOWANCES_URL, 500, ErrorCode.INTERNAL_ERROR);
    await failing;
    expect(exemption.allowances()).toBeNull();
    const reading = exemption.loadAllowances();
    http().expectOne(ALLOWANCES_URL).flush(ALLOWANCES);
    await reading;
    await exemption.loadAllowances();
    expect(exemption.allowances()).toEqual(ALLOWANCES);
  });

  describe('persons', () => {
    it('adds one to the end of the list', async () => {
      const exemption = await loaded();
      const adding = exemption.addPerson(PRIVATE_ID, { id: mia.id, name: 'Mia' });
      await answerCsrf();
      const request = http().expectOne({ method: 'POST', url: PERSONS_URL });
      expect(request.request.body).toEqual({ id: mia.id, name: 'Mia' });
      request.flush(mia);
      expect(await adding).toEqual(mia);
      expect(exemption.persons()).toEqual([alex, sam, mia]);
    });

    it('renames one in its place', async () => {
      const exemption = await loaded();
      const renaming = exemption.renamePerson(sam.id, 'Samira');
      await answerCsrf();
      const request = http().expectOne({ method: 'PATCH', url: `/api/persons/${sam.id}` });
      expect(request.request.body).toEqual({ name: 'Samira' });
      request.flush({ ...sam, name: 'Samira' });
      await renaming;
      expect(exemption.persons()?.map(({ name }) => name)).toEqual(['Alex', 'Samira']);
    });

    it('deletes one', async () => {
      const exemption = await loaded();
      const deleting = exemption.deletePerson(sam.id);
      await answerCsrf();
      http()
        .expectOne({ method: 'DELETE', url: `/api/persons/${sam.id}` })
        .flush(null);
      await deleting;
      await settle();
      expect(exemption.persons()).toEqual([alex]);
    });

    it('knows the years of everybody, alone or in a couple', async () => {
      await startSession({}, me());
      const loading = service().load();
      http().expectOne(PERSONS_URL).flush([alex, sam, mia]);
      http()
        .expectOne(YEARS_URL)
        .flush([yearInfo(2025, [alex, sam])]);
      await loading;
      const years = [alex, sam, mia].map(({ id }) => service().yearsOf(id).length);
      expect(years).toEqual([1, 1, 0]);
    });
  });
});
