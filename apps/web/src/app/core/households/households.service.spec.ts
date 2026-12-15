import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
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

  it('switches the active household, clears the offline cache and keeps the answer', async () => {
    await signedIn();
    const clear = vi.spyOn(TestBed.inject(OfflineCache), 'clear');
    const switching = service().switchTo(SHARED_ID);
    await answerCsrf();
    const request = http().expectOne({ method: 'PATCH', url: '/api/me/preferences' });
    expect(request.request.body).toEqual({ activeHouseholdId: SHARED_ID });
    request.flush({
      activeHouseholdId: SHARED_ID,
      theme: 'system',
      accent: 'petrol',
      palette: 'standard',
      language: null,
    });
    await switching;
    expect(service().activeId()).toBe(SHARED_ID);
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
    await switching;
    expect(service().activeId()).toBe(SHARED_ID);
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
