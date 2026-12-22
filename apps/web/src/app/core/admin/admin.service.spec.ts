import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import {
  INVITATIONS_URL,
  LOG_URL,
  MIA_ID,
  MIA_URL,
  OVERVIEW_URL,
  REGISTRATION_URL,
  STATUS_URL,
  TEST_MAIL_URL,
  TRANSFER_URL,
  USERS_URL,
  adminMe,
  adminOverview,
  adminStatus,
  invitation,
  logEntry,
  logPage,
  registration,
  userInfo,
  userSummary,
} from '../../../testing/admin';
import {
  answerCsrf,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { SessionOverError } from '../api/api-error';
import { ReloginService } from '../auth/relogin.service';
import { SessionService } from '../auth/session.service';
import { AdminService } from './admin.service';

const PROOF = { currentPassword: 'my password 123' };

describe('AdminService', () => {
  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideTestApp() });
    await startSession({}, adminMe());
  });
  afterEach(() => http().verify());

  const service = () => TestBed.inject(AdminService);
  const isAdmin = () => TestBed.inject(SessionService).user()?.isInstanceAdmin;

  it('reads the users and one of them', async () => {
    const users = service().users();
    http().expectOne({ method: 'GET', url: USERS_URL }).flush([userSummary()]);
    expect(await users).toEqual([userSummary()]);
    const user = service().user(MIA_ID);
    http().expectOne({ method: 'GET', url: MIA_URL }).flush(userInfo());
    expect(await user).toEqual(userInfo());
  });

  it('reads the numbers of the start page', async () => {
    const overview = service().overview();
    http().expectOne({ method: 'GET', url: OVERVIEW_URL }).flush(adminOverview());
    expect(await overview).toEqual(adminOverview());
  });

  it('reads the status', async () => {
    const status = service().status();
    http().expectOne({ method: 'GET', url: STATUS_URL }).flush(adminStatus());
    expect(await status).toEqual(adminStatus());
  });

  it('asks for a test mail without saying to whom', async () => {
    const sent = service().sendTestMail();
    await answerCsrf();
    const request = http().expectOne({ method: 'POST', url: TEST_MAIL_URL });
    expect(request.request.body).toBeNull();
    request.flush(null, { status: 204, statusText: 'No Content' });
    await sent;
  });

  it('knows that a test mail is on its way, until the session ends', async () => {
    const sent = service().sendTestMail();
    await answerCsrf();
    http().expectOne(TEST_MAIL_URL);
    expect(service().sendingTestMail()).toBe(true);
    TestBed.inject(SessionService).endLocally();
    await expect(sent).rejects.toBeInstanceOf(SessionOverError);
    expect(service().sendingTestMail()).toBe(false);
  });

  it('reads the sign-up settings and changes one of them', async () => {
    const settings = service().registration();
    http().expectOne({ method: 'GET', url: REGISTRATION_URL }).flush(registration());
    expect(await settings).toEqual(registration());
    const changed = service().updateRegistration({ registrationMode: 'closed' });
    await answerCsrf();
    const request = http().expectOne({ method: 'PATCH', url: REGISTRATION_URL });
    expect(request.request.body).toEqual({ registrationMode: 'closed' });
    request.flush(registration({ registrationMode: 'closed' }));
    expect(await changed).toEqual(registration({ registrationMode: 'closed' }));
  });

  it('reads the open invitations, creates and withdraws one', async () => {
    const open = service().invitations();
    http().expectOne({ method: 'GET', url: INVITATIONS_URL }).flush([invitation()]);
    expect(await open).toEqual([invitation()]);
    const created = service().createInvitation({ note: 'Tim' });
    await answerCsrf();
    const answer = { id: 'an id', link: 'https://x.test/', expiresAt: '2026-12-27T08:30:00.000Z' };
    const request = http().expectOne({ method: 'POST', url: INVITATIONS_URL });
    expect(request.request.body).toEqual({ note: 'Tim' });
    request.flush(answer);
    expect(await created).toEqual(answer);
    const withdrawn = service().withdrawInvitation('an id');
    await settle();
    http()
      .expectOne({ method: 'DELETE', url: `${INVITATIONS_URL}/an%20id` })
      .flush(null, { status: 204, statusText: 'No Content' });
    await withdrawn;
  });

  it('reads the log', async () => {
    const log = service().log();
    http()
      .expectOne({ method: 'GET', url: LOG_URL })
      .flush(logPage([logEntry()]));
    expect(await log).toEqual(logPage([logEntry()]));
    void service().log({ cursor: 'c1' });
    http().expectOne({ method: 'GET', url: `${LOG_URL}?cursor=c1` });
  });

  it.each([
    ['deactivate', 'deactivate', undefined],
    ['activate', 'activate', undefined],
    ['signOut', 'sign-out', undefined],
    ['createPasswordLink', 'password-reset-link', PROOF],
    ['resetSecondFactor', 'mfa-reset', PROOF],
    ['delete', 'deletion', PROOF],
  ] as const)('%s posts to …/%s', async (method, path, proof) => {
    const done = proof
      ? service()[method as 'delete'](MIA_ID, proof)
      : service()[method as 'activate'](MIA_ID);
    await answerCsrf();
    const request = http().expectOne({ method: 'POST', url: `${MIA_URL}/${path}` });
    expect(request.request.body).toEqual(proof ?? null);
    request.flush(null, { status: 204, statusText: 'No Content' });
    await done;
  });

  it('transfers the role', async () => {
    const body = { ...PROOF, userId: MIA_ID, code: '123456' };
    const done = service().transfer(body);
    await answerCsrf();
    const request = http().expectOne({ method: 'POST', url: TRANSFER_URL });
    expect(request.request.body).toEqual(body);
    request.flush(null, { status: 204, statusText: 'No Content' });
    await done;
  });

  it('reads the session again after a 403, before the caller hears of it', async () => {
    const users = service()
      .users()
      .catch(() => isAdmin());
    failWith(USERS_URL, 403, ErrorCode.FORBIDDEN);
    await settle();
    http().expectOne('/api/auth/me').flush(me());
    expect(await users).toBe(false);
  });

  it('throws the 403 also if the session cannot be read', async () => {
    const users = service().users();
    const caught = expect(users).rejects.toMatchObject({ code: ErrorCode.FORBIDDEN });
    failWith(USERS_URL, 403, ErrorCode.FORBIDDEN);
    await settle();
    failWith('/api/auth/me', 500, ErrorCode.INTERNAL_ERROR);
    await caught;
    expect(isAdmin()).toBe(true);
  });

  it('never sends a change again after D02', async () => {
    const done = expect(service().deactivate(MIA_ID)).rejects.toMatchObject({ status: 401 });
    await answerCsrf();
    failWith(`${MIA_URL}/deactivate`, 401, ErrorCode.UNAUTHENTICATED);
    await settle();
    const relogin = TestBed.inject(ReloginService);
    expect(relogin.open()).toBe(true);
    const signedIn = relogin.signIn('my password 123');
    await settle();
    http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
    await answerCsrf();
    http().expectOne('/api/auth/me').flush(adminMe());
    await signedIn;
    await done;
    await settle();
    http().expectNone(`${MIA_URL}/deactivate`);
  });
});
