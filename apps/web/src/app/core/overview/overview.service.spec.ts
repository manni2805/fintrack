import { TestBed } from '@angular/core/testing';
import { ErrorCode, type MeResponse } from '@fintrack/shared';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerRefresh,
  answerSwitch,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { overviewInfo } from '../../../testing/overview';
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
import { HouseholdsService } from '../households/households.service';
import { OverviewService } from './overview.service';

const URL = `/api/households/${PRIVATE_ID}/overview`;
const SHARED_URL = `/api/households/${SHARED_ID}/overview`;

const inShared = (): MeResponse =>
  withHouseholds(me(), [privateSummary(), sharedSummary()], SHARED_ID);

describe('OverviewService', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({ providers: provideTestApp({ overview: 'backend' }) }),
  );
  afterEach(() => http().verify());

  const service = () => TestBed.inject(OverviewService);

  it('reads the overview of the active household', async () => {
    await startSession({}, me());
    const loading = service().load();
    http().expectOne({ method: 'GET', url: URL }).flush(overviewInfo());
    expect(await loading).toBeNull();
    expect(service().overview()).toEqual(overviewInfo());
    expect(service().error()).toBeNull();
  });

  it('keeps the overview it has when reading again fails, and says why', async () => {
    await startSession({}, me());
    const first = service().load();
    http().expectOne(URL).flush(overviewInfo());
    await first;
    const again = service().load();
    failWith(URL, 500, ErrorCode.INTERNAL_ERROR);
    const error = await again;
    expect(error?.status).toBe(500);
    expect(service().error()).toBe(error);
    expect(service().overview()).toEqual(overviewInfo());
  });

  it('shows only the answer of the last read', async () => {
    await startSession({}, me());
    const first = service().load();
    const second = service().load();
    const [older, newer] = http().match(URL);
    newer?.flush(overviewInfo({ recentBookings: [] }));
    older?.flush(overviewInfo());
    await Promise.all([first, second]);
    expect(service().overview()?.recentBookings).toEqual([]);
  });

  it('drops an answer for a household that is no longer the active one', async () => {
    await startSession({}, me());
    const loading = service().load();
    const request = http().expectOne(URL);
    const switching = TestBed.inject(HouseholdsService).switchTo(SHARED_ID);
    await answerCsrf();
    await answerSwitch(inShared());
    await switching;
    request.flush(overviewInfo());
    await loading;
    expect(service().overview()).toBeNull();
    const shared = service().load();
    http()
      .expectOne(SHARED_URL)
      .flush(overviewInfo({ balance: null }));
    await shared;
    expect(service().overview()?.balance).toBeNull();
  });

  it('shows nothing of a household that answers 404, and reads the rights again', async () => {
    await startSession({}, me());
    const first = service().load();
    http().expectOne(URL).flush(overviewInfo());
    await first;
    const again = service().load();
    failWith(URL, 404, ErrorCode.NOT_FOUND);
    expect((await again)?.status).toBe(404);
    expect(service().overview()).toBeNull();
    await answerRefresh(me());
  });

  it('forgets the overview when the session ends', async () => {
    await startSession({}, me());
    const first = service().load();
    http().expectOne(URL).flush(overviewInfo());
    await first;
    const late = service().load();
    http().expectOne(URL);
    TestBed.inject(SessionService).endLocally();
    // The request of the session that ended is no error of the next one.
    expect(await late).toBeNull();
    await settle();
    expect(service().overview()).toBeNull();
    expect(service().error()).toBeNull();
  });

  describe('the visible sections (B23)', () => {
    const PATCH = { method: 'PATCH', url: '/api/me/preferences' };

    it('saves only what is given, for the household it is about', async () => {
      await startSession({}, inShared());
      const saving = service().saveSections(PRIVATE_ID, { goalsDue: false });
      await answerCsrf();
      const request = http().expectOne(PATCH);
      expect(request.request.body).toEqual({
        pageViews: { [PRIVATE_ID]: { home: { goalsDue: false } } },
      });
      request.flush({});
      await saving;
    });

    it('reads the rights again when the household is gone', async () => {
      await startSession({}, me());
      const saving = service().saveSections(PRIVATE_ID, null);
      const refused = expect(saving).rejects.toMatchObject({ status: 404 });
      await answerCsrf();
      failWith(PATCH, 404, ErrorCode.NOT_FOUND);
      await refused;
      await answerRefresh(me());
    });
  });

  it('asks nothing without an active household', async () => {
    await startSession({}, { ...me(), activeHouseholdId: null, activeMembership: null });
    expect(await service().load()).toBeNull();
    expect(service().overview()).toBeNull();
  });
});
