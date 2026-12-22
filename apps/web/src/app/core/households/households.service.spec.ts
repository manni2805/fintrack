import { TestBed } from '@angular/core/testing';
import { ErrorCode, type HouseholdSharing } from '@fintrack/shared';
import {
  answerCsrf,
  failWith,
  field,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerRefresh,
  detailOf,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { ApiError } from '../api/api-error';
import { ReloginService } from '../auth/relogin.service';
import { SessionService } from '../auth/session.service';
import { OfflineCache } from '../offline/offline-cache';
import { HouseholdsService } from './households.service';

describe('HouseholdsService', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => http().verify());

  const service = () => TestBed.inject(HouseholdsService);
  const session = () => TestBed.inject(SessionService);
  const signedIn = (active = PRIVATE_ID) =>
    startSession({}, withHouseholds(me(), [privateSummary(), sharedSummary()], active));

  /** The user as a member who can only view the active shared household. */
  const asMember = (sharing: Partial<HouseholdSharing> = {}) =>
    withHouseholds(
      me(),
      [privateSummary(), sharedSummary({ role: 'member', canEdit: false })],
      SHARED_ID,
      sharing,
    );

  it('knows the households of /api/auth/me without counts until the list is loaded', async () => {
    await signedIn();
    expect(service().activeId()).toBe(PRIVATE_ID);
    expect(
      service()
        .households()
        .map((h) => [h.id, h.memberCount]),
    ).toEqual([
      [PRIVATE_ID, null],
      [SHARED_ID, null],
    ]);
    expect(service().active()?.isPrivate).toBe(true);
  });

  it('loads GET /api/households with role and member count (B17)', async () => {
    await signedIn(SHARED_ID);
    const loading = service().load();
    http()
      .expectOne({ method: 'GET', url: '/api/households' })
      .flush([privateSummary(), sharedSummary({ memberCount: 3 })]);
    await loading;
    expect(service().active()).toEqual(sharedSummary({ memberCount: 3 }));
  });

  it('switches the active household, clears the offline cache and reads its rights', async () => {
    await signedIn();
    const clear = vi.spyOn(TestBed.inject(OfflineCache), 'clear');
    const switching = service().switchTo(SHARED_ID);
    await answerCsrf();
    const request = http().expectOne({ method: 'PATCH', url: '/api/me/preferences' });
    expect(request.request.body).toEqual({ activeHouseholdId: SHARED_ID });
    request.flush({ activeHouseholdId: SHARED_ID, ...me().preferences });
    await settle();
    // Household and rights change together: nothing is shown with the rights of the other one.
    expect(service().activeId()).toBe(PRIVATE_ID);
    http()
      .expectOne('/api/auth/me')
      .flush(asMember({ shareBalances: false }));
    await switching;
    expect(service().activeId()).toBe(SHARED_ID);
    expect(service().can('accounts.read')).toBe(false);
    expect(service().can('goals.read')).toBe(true);
    expect(clear).toHaveBeenCalled();
  });

  it('keeps a switch whose session had expired after the same user signed in again (E5)', async () => {
    await signedIn();
    const switching = service().switchTo(SHARED_ID);
    await answerCsrf('old');
    failWith({ method: 'PATCH', url: '/api/me/preferences' }, 401, ErrorCode.UNAUTHENTICATED);
    await settle();
    const signingIn = TestBed.inject(ReloginService).signIn('my password 123');
    await settle();
    http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
    await answerCsrf('new');
    // The session still names the private household; the replayed PATCH makes the shared one active.
    http()
      .expectOne('/api/auth/me')
      .flush(withHouseholds(me(), [privateSummary(), sharedSummary()], PRIVATE_ID));
    await signingIn;
    await settle();
    http().expectOne({ method: 'PATCH', url: '/api/me/preferences' }).flush({
      activeHouseholdId: SHARED_ID,
      theme: 'system',
      accent: 'petrol',
      palette: 'standard',
      language: null,
    });
    await settle();
    http().expectOne('/api/auth/me').flush(asMember());
    await switching;
    expect(service().activeId()).toBe(SHARED_ID);
  });

  describe('the rights in the active household (ADR 0011)', () => {
    it('decides with the role and the switches of the session, without a request', async () => {
      await startSession({}, asMember({ shareGoals: false, shareExemption: false }));
      const areas = ['goals.read', 'rates.read', 'accounts.read', 'exemption.read'] as const;
      expect(areas.filter((area) => service().can(area))).toEqual(['rates.read', 'accounts.read']);
      expect(service().can('accounts.create')).toBe(false);
      expect(service().can('household.rename')).toBe(false);
    });

    it('allows nothing while nobody is signed in or there is no active household', async () => {
      expect(service().can('household.read')).toBe(false);
      await startSession({}, withHouseholds(me(), [], null));
      expect(service().membership()).toBeNull();
      expect(service().can('household.read')).toBe(false);
    });

    it('keeps a switch to another household when reading its rights fails', async () => {
      await startSession(
        {},
        withHouseholds(me(), [privateSummary(), sharedSummary({ role: 'member' })]),
      );
      const switching = service().switchTo(SHARED_ID);
      await answerCsrf();
      http()
        .expectOne({ method: 'PATCH', url: '/api/me/preferences' })
        .flush({ activeHouseholdId: SHARED_ID, ...me().preferences });
      await settle();
      failWith('/api/auth/me', 500, ErrorCode.INTERNAL_ERROR);
      await switching;
      expect(service().activeId()).toBe(SHARED_ID);
      expect(service().can('accounts.read')).toBe(false);
    });

    it('has everything in the private household, also when reading its rights fails', async () => {
      const households = [privateSummary(), sharedSummary()];
      await startSession({}, withHouseholds(me(), households, SHARED_ID));
      const switching = service().switchTo(PRIVATE_ID);
      await answerCsrf();
      http()
        .expectOne({ method: 'PATCH', url: '/api/me/preferences' })
        .flush({ ...me().preferences, activeHouseholdId: PRIVATE_ID });
      await settle();
      failWith('/api/auth/me', 500, ErrorCode.INTERNAL_ERROR);
      await switching;
      expect(service().activeId()).toBe(PRIVATE_ID);
      expect(service().can('exemption.read')).toBe(true);
    });

    it('follows the switches and the role that S13 reads or changes', async () => {
      await startSession({}, asMember());
      const reading = service().detail(SHARED_ID);
      const member = sharedSummary({ role: 'member', canEdit: false });
      http()
        .expectOne(`/api/households/${SHARED_ID}`)
        .flush(detailOf(member, { shareBalances: false }));
      await reading;
      expect(service().can('accounts.read')).toBe(false);

      const changing = service().update(SHARED_ID, { shareExemption: false });
      await answerCsrf();
      http()
        .expectOne({ method: 'PATCH', url: `/api/households/${SHARED_ID}` })
        .flush(detailOf(sharedSummary(), { shareExemption: false }));
      await changing;
      expect(service().can('accounts.read')).toBe(true);
      expect(service().can('exemption.read')).toBe(false);
    });

    it('follows a changed role in the list of households (B17), also after an old list', async () => {
      await startSession({}, asMember({ shareBalances: false }));
      const loading = service().load();
      http().expectOne('/api/households').flush([privateSummary(), sharedSummary()]);
      await loading;
      expect(service().can('accounts.read')).toBe(true);
      // Signing in again reads the session only: it is newer than the list.
      const refreshing = session().refresh();
      await settle();
      http()
        .expectOne('/api/auth/me')
        .flush(asMember({ shareBalances: false }));
      await refreshing;
      expect(service().can('accounts.read')).toBe(false);
    });

    it.each([
      [403, ErrorCode.FORBIDDEN],
      [404, ErrorCode.NOT_FOUND],
    ])('reads them again once when requests are refused (%i)', async (status, code) => {
      await startSession({}, asMember());
      const refused = Promise.allSettled([
        service().members(SHARED_ID),
        service().detail(SHARED_ID),
      ]);
      failWith(`/api/households/${SHARED_ID}/members`, status, code);
      failWith(`/api/households/${SHARED_ID}`, status, code);
      await answerRefresh(asMember({ shareBalances: false }), [
        privateSummary(),
        sharedSummary({ role: 'member', canEdit: false }),
      ]);
      expect((await refused).map((result) => result.status)).toEqual(['rejected', 'rejected']);
      expect(service().can('accounts.read')).toBe(false);
    });

    it('does not read them again after an error that says nothing about rights', async () => {
      await startSession({}, asMember());
      const leaving = service()
        .leave(SHARED_ID)
        .catch((error: unknown) => error);
      await answerCsrf();
      failWith(
        { method: 'POST', url: `/api/households/${SHARED_ID}/leave` },
        409,
        ErrorCode.LAST_ADMIN,
      );
      expect(await leaving).toBeInstanceOf(ApiError);
      await settle();
      http().expectNone('/api/auth/me');
    });

    it('does not take the answer for another household', async () => {
      await startSession({}, asMember());
      const reading = service().detail(PRIVATE_ID);
      http().expectOne(`/api/households/${PRIVATE_ID}`).flush(detailOf(privateSummary()));
      await reading;
      expect(service().membership()?.role).toBe('member');
    });
  });

  it('creates a household, then reads the session and the list again (B18)', async () => {
    await signedIn();
    const creating = service().create('Wir zwei');
    await answerCsrf();
    const post = http().expectOne({ method: 'POST', url: '/api/households' });
    expect(post.request.body).toEqual({ name: 'Wir zwei' });
    post.flush(detailOf(sharedSummary({ memberCount: 1 })), {
      status: 201,
      statusText: 'Created',
    });
    await settle();
    // The server made the new household active.
    http()
      .expectOne('/api/auth/me')
      .flush(withHouseholds(me(), [privateSummary(), sharedSummary()], SHARED_ID));
    await settle();
    http()
      .expectOne('/api/households')
      .flush([privateSummary(), sharedSummary({ memberCount: 1 })]);
    const created = await creating;
    expect(created.id).toBe(SHARED_ID);
    expect(service().activeId()).toBe(SHARED_ID);
    expect(service().active()?.memberCount).toBe(1);
  });

  it('passes a field error of the API on and changes nothing', async () => {
    await signedIn();
    const creating = service().create('Privat');
    await answerCsrf();
    failWith({ method: 'POST', url: '/api/households' }, 400, ErrorCode.VALIDATION_FAILED, {
      errors: { name: field('HOUSEHOLD_NAME_TAKEN') },
    });
    const error = await creating.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).fieldErrors['name']?.code).toBe('HOUSEHOLD_NAME_TAKEN');
    expect(service().activeId()).toBe(PRIVATE_ID);
  });

  it('forgets the list when the session ends', async () => {
    await signedIn();
    const loading = service().load();
    http().expectOne('/api/households').flush([privateSummary(), sharedSummary()]);
    await loading;
    session().endLocally();
    expect(service().households()).toEqual([]);
  });

  it('refreshes the session with the re-login dialog allowed', async () => {
    await signedIn();
    const refreshing = session().refresh();
    await settle();
    http()
      .expectOne('/api/auth/me')
      .flush(withHouseholds(me(), [privateSummary()]));
    await refreshing;
    expect(
      service()
        .households()
        .map((h) => h.id),
    ).toEqual([PRIVATE_ID]);
  });
});
