import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { PRIVATE_ID, answerRefresh } from '../../../testing/households';
import {
  answerCsrf,
  failWith,
  http,
  me,
  provideTestApp,
  startSession,
} from '../../../testing/test-app';
import { PageViewsService } from './page-views.service';

const PATCH = { method: 'PATCH', url: '/api/me/preferences' };

describe('PageViewsService', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => http().verify());
  const service = () => TestBed.inject(PageViewsService);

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
