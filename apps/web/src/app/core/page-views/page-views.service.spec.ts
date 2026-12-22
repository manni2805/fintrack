import { TestBed } from '@angular/core/testing';
import { DEFAULT_PAGE_VIEWS, ErrorCode, pageViews } from '@fintrack/shared';
import { PRIVATE_ID, SHARED_ID, answerRefresh } from '../../../testing/households';
import {
  answerCsrf,
  failWith,
  http,
  me,
  provideTestApp,
  startSession,
} from '../../../testing/test-app';
import { SessionService } from '../auth/session.service';
import { PageViewsService } from './page-views.service';

const GET = { method: 'GET', url: '/api/me/preferences' };
const PATCH = { method: 'PATCH', url: '/api/me/preferences' };
const goalsOff = pageViews({ account: { goals: false } });

describe('PageViewsService', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({ providers: provideTestApp({ pageViews: 'backend' }) }),
  );
  afterEach(() => http().verify());
  const service = () => TestBed.inject(PageViewsService);
  const account = (id = PRIVATE_ID) => service().of(id, 'account');

  it('knows nothing until the answer, then what each household has', async () => {
    await startSession({}, me());
    expect(account()).toBeNull();
    const loading = service().load();
    expect(account()).toBeNull();
    http()
      .expectOne(GET)
      .flush({ pageViews: { [PRIVATE_ID]: goalsOff } });
    await loading;
    expect(account()).toEqual({ ...DEFAULT_PAGE_VIEWS.account, goals: false });
    expect(service().of(PRIVATE_ID, 'exemption')).toEqual(DEFAULT_PAGE_VIEWS.exemption);
    // A household joined since then: nobody has chosen anything there.
    expect(account(SHARED_ID)).toEqual(DEFAULT_PAGE_VIEWS.account);
  });

  it('falls back to the defaults when the choice cannot be read, but keeps a known one', async () => {
    await startSession({}, me());
    const fail = async () => {
      const loading = service().load();
      failWith(GET, 500, ErrorCode.INTERNAL_ERROR);
      await loading;
    };
    await fail();
    expect(account()).toEqual(DEFAULT_PAGE_VIEWS.account);
    const loading = service().load();
    http()
      .expectOne(GET)
      .flush({ pageViews: { [PRIVATE_ID]: goalsOff } });
    await loading;
    await fail();
    expect(account()?.goals).toBe(false);
  });

  it('takes the answer to a change, not that of a read sent before it', async () => {
    await startSession({}, me());
    const loading = service().load();
    const older = http().expectOne(GET);
    const saving = service().save(PRIVATE_ID, 'account', { goals: false });
    await answerCsrf();
    http()
      .expectOne(PATCH)
      .flush({ pageViews: { [PRIVATE_ID]: goalsOff } });
    await saving;
    older.flush({ pageViews: { [PRIVATE_ID]: DEFAULT_PAGE_VIEWS } });
    await loading;
    expect(account()?.goals).toBe(false);
  });

  it('forgets everything when the session ends, also what is on its way', async () => {
    await startSession({}, me());
    const loading = service().load();
    http()
      .expectOne(GET)
      .flush({ pageViews: { [PRIVATE_ID]: goalsOff } });
    await loading;
    const late = service().load();
    http().expectOne(GET);
    TestBed.inject(SessionService).endLocally();
    await late;
    expect(account()).toBeNull();
  });

  it('saves only what is given, for the household and the page it is about', async () => {
    await startSession({}, me());
    const saving = service().save(PRIVATE_ID, 'home', { goalsDue: false });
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
    const saving = service().save(PRIVATE_ID, 'home', null);
    const refused = expect(saving).rejects.toMatchObject({ status: 404 });
    await answerCsrf();
    failWith(PATCH, 404, ErrorCode.NOT_FOUND);
    await refused;
    await answerRefresh(me());
  });
});
