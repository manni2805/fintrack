import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import {
  answerCsrf,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { MfaService } from './mfa.service';
import { SessionService } from './session.service';

const ENROLMENT = { secret: 'JBSWY3DPEHPK3PXP', otpauthUri: 'otpauth://totp/FinTrack:x?secret=J' };
const CODES = ['ABCD-EFGH-JKMN-PQRS', 'TVWX-YZ01-2345-6789'];
const PROOF = { currentPassword: 'my password 123', code: '123456' };

describe('MfaService (ADR 0024)', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => http().verify());

  const mfa = () => TestBed.inject(MfaService);
  const session = () => TestBed.inject(SessionService);

  /** The token the next state-changing request sends; `fetched` when it had to be asked for. */
  async function nextToken(answer?: string): Promise<string | null> {
    const patch = firstValueFrom(TestBed.inject(HttpClient).patch('/api/me', { name: 'x' }));
    if (answer) await answerCsrf(answer);
    else await settle();
    const request = http().expectOne('/api/me');
    request.flush(me().user);
    await patch;
    return request.request.headers.get('X-CSRF-Token');
  }

  describe('in the profile', () => {
    beforeEach(() => startSession({}, me()));

    it('reads the state', async () => {
      const status = mfa().status();
      const answer = { enabled: false, enabledAt: null, recoveryCodesLeft: 0, policy: 'optional' };
      http().expectOne({ method: 'GET', url: '/api/me/mfa' }).flush(answer);
      await expect(status).resolves.toEqual(answer);
    });

    it('sets up: password, then the first code; the session is a new one afterwards', async () => {
      const started = mfa().startEnrolment('my password 123');
      await answerCsrf('old');
      const start = http().expectOne({ method: 'POST', url: '/api/me/mfa/enrolment' });
      expect(start.request.body).toEqual({ currentPassword: 'my password 123' });
      start.flush(ENROLMENT);
      await expect(started).resolves.toEqual(ENROLMENT);

      const confirmed = mfa().confirmEnrolment('123456');
      await settle();
      const confirm = http().expectOne('/api/me/mfa/enrolment/confirm');
      expect(confirm.request.body).toEqual({ code: '123456' });
      confirm.flush({ recoveryCodes: CODES });
      // The codes are shown once: nothing that could fail stands between the answer and the page.
      await expect(confirmed).resolves.toEqual(CODES);
      await expect(nextToken('new')).resolves.toBe('new');
    });

    it('creates new recovery codes with password and code', async () => {
      const created = mfa().newRecoveryCodes(PROOF);
      await answerCsrf('old');
      const request = http().expectOne({ method: 'POST', url: '/api/me/mfa/recovery-codes' });
      expect(request.request.body).toEqual(PROOF);
      request.flush({ recoveryCodes: CODES });
      await expect(created).resolves.toEqual(CODES);
      await expect(nextToken()).resolves.toBe('old');
    });

    it('replaces the authenticator; the session is a new one afterwards', async () => {
      const started = mfa().startReplacement(PROOF);
      await answerCsrf('old');
      const start = http().expectOne({ method: 'POST', url: '/api/me/mfa/replacement' });
      expect(start.request.body).toEqual(PROOF);
      start.flush(ENROLMENT);
      await expect(started).resolves.toEqual(ENROLMENT);

      const confirmed = mfa().confirmReplacement('654321');
      await settle();
      const confirm = http().expectOne('/api/me/mfa/replacement/confirm');
      expect(confirm.request.body).toEqual({ code: '654321' });
      confirm.flush(null, { status: 204, statusText: 'No Content' });
      await confirmed;
      await expect(nextToken('new')).resolves.toBe('new');
    });

    it('turns off with password and code', async () => {
      const off = mfa().turnOff(PROOF);
      await answerCsrf('old');
      const request = http().expectOne({ method: 'POST', url: '/api/me/mfa/turn-off' });
      expect(request.request.body).toEqual(PROOF);
      request.flush(null, { status: 204, statusText: 'No Content' });
      await off;
      await expect(nextToken()).resolves.toBe('old');
    });
  });

  describe('during sign-in', () => {
    beforeEach(async () => {
      await startSession({}, null);
      const signedIn = session().signIn('user@example.com', 'my password 123');
      await answerCsrf('pre-session');
      http().expectOne('/api/auth/login').flush({ status: 'mfaEnrolmentRequired' });
      await signedIn;
    });

    it('sets up and signs in: the codes first, then the user', async () => {
      const started = mfa().startRequiredEnrolment();
      await answerCsrf('pending');
      http().expectOne({ method: 'POST', url: '/api/auth/mfa/enrolment' }).flush(ENROLMENT);
      await expect(started).resolves.toEqual(ENROLMENT);

      const confirmed = mfa().confirmRequiredEnrolment('123456');
      await settle();
      const confirm = http().expectOne('/api/auth/mfa/enrolment/confirm');
      expect(confirm.request.body).toEqual({ code: '123456' });
      confirm.flush({ status: 'signedIn', recoveryCodes: CODES });
      await expect(confirmed).resolves.toEqual(CODES);
      expect(session().user()).toBeNull();

      const completed = session().completeSignIn();
      await answerCsrf('signed-in');
      http().expectOne('/api/auth/me').flush(me());
      await completed;
      expect(session().user()?.email).toBe('user@example.com');
      expect(session().pendingStep()).toBeNull();
    });

    it.each([
      [401, ErrorCode.MFA_SIGN_IN_EXPIRED, 'expired'],
      [409, ErrorCode.MFA_ALREADY_ENABLED, 'alreadySetUp'],
    ] as const)('%i %s ends the pending sign-in with a note', async (status, code, note) => {
      const started = mfa().startRequiredEnrolment();
      await answerCsrf('pending');
      failWith('/api/auth/mfa/enrolment', status, code);
      await expect(started).rejects.toMatchObject({ code });
      expect(session().pendingStep()).toBeNull();
      expect(session().takeSignInNote()).toBe(note);
    });

    it('an expired key keeps the pending sign-in: the set-up can start again', async () => {
      const confirmed = mfa().confirmRequiredEnrolment('123456');
      await answerCsrf('pending');
      failWith('/api/auth/mfa/enrolment/confirm', 409, ErrorCode.MFA_ENROLMENT_EXPIRED);
      await expect(confirmed).rejects.toMatchObject({ code: ErrorCode.MFA_ENROLMENT_EXPIRED });
      expect(session().pendingStep()).toBe('mfaEnrolmentRequired');
    });
  });
});
