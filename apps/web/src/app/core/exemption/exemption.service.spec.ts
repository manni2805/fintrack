import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import {
  ALLOWANCES,
  ALLOWANCES_URL,
  PERSONS_URL,
  YEARS_URL,
  alex,
  mia,
  orderInfo,
  sam,
  summaryOf,
  withOrders,
  yearInfo,
  yearUrl,
} from '../../../testing/exemption';
import {
  PRIVATE_ID,
  SHARED_ID,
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

  it('is not available in a shared household and asks for nothing there', async () => {
    await startSession({}, withHouseholds(me(), [sharedSummary()], SHARED_ID));
    await service().load();
    expect(service().available()).toBe(false);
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
      await expect(again).rejects.toMatchObject({ status: 500 });
      expect(exemption.year(YEAR.id)).toEqual(YEAR);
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

    it('knows who has a year, alone or in a couple', async () => {
      await startSession({}, me());
      const loading = service().load();
      http().expectOne(PERSONS_URL).flush([alex, sam, mia]);
      http()
        .expectOne(YEARS_URL)
        .flush([yearInfo(2025, [alex, sam])]);
      await loading;
      expect([alex, sam, mia].map(({ id }) => service().hasYears(id))).toEqual([true, true, false]);
    });
  });
});
