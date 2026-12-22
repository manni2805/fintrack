import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import { accountInfo } from '../../../testing/accounts';
import {
  PRIVATE_ID,
  SHARED_ID,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  type Silence,
  answer,
  newDevice,
  noAnswer,
  onDevice,
  openApp,
  removeDevice,
  settleStore,
  startOffline,
  withoutDatabases,
} from '../../../testing/offline';
import { answerCsrf, failWith, http, me, settle, startSession } from '../../../testing/test-app';
import { AccountsService } from '../accounts/accounts.service';
import { ApiError } from '../api/api-error';
import { SessionService } from '../auth/session.service';
import { CLOCK } from '../clock';
import { HouseholdsService } from '../households/households.service';
import { Connectivity } from '../network/connectivity';

const ACCOUNTS = `/api/households/${SHARED_ID}/accounts`;
const DAY_MS = 24 * 60 * 60_000;
const A = withHouseholds(me({ name: 'Ann' }), [privateSummary(), sharedSummary()], SHARED_ID);
const B = withHouseholds(
  me({ id: '99999999-9999-4999-8999-999999999999', email: 'b@example.com', name: 'Ben' }),
  [privateSummary({ id: '55555555-5555-4555-8555-555555555555' }), sharedSummary()],
  SHARED_ID,
);

const session = () => TestBed.inject(SessionService);
const names = () =>
  TestBed.inject(AccountsService)
    .list()
    ?.map(({ name }) => name);
const get = <T>(url: string) => firstValueFrom(TestBed.inject(HttpClient).get<T>(url));

/** Ann has seen her accounts on this device. */
async function annWasHere(): Promise<void> {
  openApp();
  await startSession({}, A);
  await readAccounts('Holiday money');
}

async function readAccounts(name: string): Promise<void> {
  const loading = TestBed.inject(AccountsService).load();
  await answer(ACCOUNTS, [accountInfo({ name })]);
  await loading;
}

async function signIn(user: typeof A): Promise<void> {
  const done = session().signIn(user.user.email, 'some password');
  await answerCsrf();
  http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
  await answerCsrf();
  http().expectOne('/api/auth/me').flush(user);
  await done;
  await settleStore();
}

describe('reading without a connection (ADR 0014)', () => {
  beforeEach(newDevice);
  afterEach(() => {
    TestBed.resetTestingModule();
    removeDevice();
  });

  it.each<Silence>(['no network', 502, 503, 504])(
    'starts with the user and the data seen last: %s',
    async (how) => {
      await annWasHere();
      openApp();
      await startOffline(how);
      expect(session().unavailable()).toBe(false);
      expect(session().user()?.name).toBe('Ann');
      expect(TestBed.inject(Connectivity).online()).toBe(false);
      await TestBed.inject(AccountsService).load();
      expect(names()).toEqual(['Holiday money']);
    },
  );

  it('shows the data seen last when only a later request gets no answer', async () => {
    await annWasHere();
    openApp();
    await startSession({}, A);
    const loading = TestBed.inject(AccountsService).load();
    await noAnswer(ACCOUNTS, 502);
    await loading;
    expect(names()).toEqual(['Holiday money']);
    expect(TestBed.inject(Connectivity).online()).toBe(false);
  });

  it('online the answer of the API always wins', async () => {
    await annWasHere();
    openApp();
    await startSession({}, A);
    await readAccounts('Renamed');
    expect(names()).toEqual(['Renamed']);
  });

  it('does not start with a FinTrack that nobody has opened here', async () => {
    openApp();
    await startOffline();
    expect(session().unavailable()).toBe(true);
    expect(session().user()).toBeNull();
  });

  it.each([
    [403, ErrorCode.FORBIDDEN],
    [404, ErrorCode.NOT_FOUND],
    [500, ErrorCode.INTERNAL_ERROR],
  ])('%s is an answer, which stored data never replaces', async (status, code) => {
    await annWasHere();
    const asked = get(ACCOUNTS).catch((error: unknown) => error);
    await settle();
    failWith(ACCOUNTS, status, code);
    expect(await asked).toMatchObject({ status });
    const kept = await onDevice();
    if (status === 500) expect(kept).toContain('Holiday money');
    else expect(kept).not.toContain('Holiday money');
  });

  it('keeps nothing of an address that is not on the list', async () => {
    await annWasHere();
    const asked = get('/api/me/sessions');
    await answer('/api/me/sessions', [{ publicId: 'secret-session' }]);
    await asked;
    expect(await onDevice()).not.toContain('secret-session');
  });

  describe('nothing stays', () => {
    async function expectEmpty(): Promise<void> {
      const kept = await onDevice();
      expect(kept).not.toContain('Ann');
      expect(kept).not.toContain('Holiday money');
      openApp();
      await startOffline();
      expect(session().user()).toBeNull();
      expect(session().unavailable()).toBe(true);
    }

    it('after a sign-out', async () => {
      await annWasHere();
      const done = session().signOut();
      await answerCsrf();
      http().expectOne('/api/auth/logout').flush(null);
      await done;
      await expectEmpty();
    });

    it.each<Silence>(['no network', 504])('after a sign-out without an answer: %s', async (how) => {
      await annWasHere();
      const done = session().signOut();
      await answerCsrf();
      await noAnswer('/api/auth/logout', how);
      await done;
      expect(session().user()).toBeNull();
      await expectEmpty();
    });

    it('after any 401', async () => {
      await annWasHere();
      void get('/api/me/sessions').catch(() => undefined);
      await settle();
      failWith('/api/me/sessions', 401, ErrorCode.UNAUTHENTICATED);
      await expectEmpty();
    });

    it('when the session is over at the next start', async () => {
      await annWasHere();
      openApp();
      await startSession({}, null);
      await expectEmpty();
    });

    it('when the app is closed before the data is deleted', async () => {
      await annWasHere();
      await withoutDatabases(async () => {
        openApp();
        await startSession({}, A);
        session().endLocally();
        await settleStore();
      });
      // The leftovers are still there; they are never shown, and the start deletes them.
      expect(await onDevice()).toContain('Holiday money');
      openApp();
      await startOffline();
      expect(session().user()).toBeNull();
      expect(await onDevice()).not.toContain('Holiday money');
    });

    it('when the app is closed while the server signs out', async () => {
      await annWasHere();
      void session().signOut();
      await answerCsrf();
      http().expectOne('/api/auth/logout');
      await expectEmpty();
    });

    it('for the next user', async () => {
      await annWasHere();
      session().endLocally();
      await signIn(B);
      expect(await onDevice()).not.toContain('Holiday money');
      openApp();
      await startOffline();
      expect(session().user()?.name).toBe('Ben');
      const loading = TestBed.inject(AccountsService).load();
      await noAnswer('/api/auth/me');
      await loading;
      expect(names()).toBeUndefined();
      expect(TestBed.inject(AccountsService).error()?.status).toBe(0);
    });

    it('when the start finds another user', async () => {
      await annWasHere();
      openApp();
      await startSession({}, B);
      const kept = await onDevice();
      expect(kept).not.toContain('Ann');
      expect(kept).not.toContain('Holiday money');
      expect(kept).toContain('Ben');
    });

    it.each([
      ['30 days', 30 * DAY_MS + 60_000],
      ['a clock that was set back', -2 * DAY_MS],
    ])('after %s', async (_, later) => {
      await annWasHere();
      openApp();
      TestBed.overrideProvider(CLOCK, { useValue: () => new Date(Date.now() + later) });
      await startOffline();
      expect(session().user()).toBeNull();
      expect(await onDevice()).not.toContain('Holiday money');
    });

    it('of rights that the user no longer has', async () => {
      await annWasHere();
      openApp();
      const hidden = { ...sharedSummary(), role: 'member' as const, canEdit: false };
      const now = withHouseholds(A, [privateSummary(), hidden], SHARED_ID);
      await startSession(
        {},
        {
          ...now,
          activeMembership: { ...now.activeMembership!, shareBalances: false },
        },
      );
      expect(await onDevice()).not.toContain('Holiday money');
    });
  });

  describe('a late answer is not kept', () => {
    it('after the sign-out', async () => {
      await annWasHere();
      void get(ACCOUNTS).catch(() => undefined);
      await settle();
      const late = http().expectOne(ACCOUNTS);
      session().endLocally();
      if (!late.cancelled) late.flush([accountInfo({ name: 'Late' })]);
      expect(await onDevice()).not.toContain('Late');
    });

    it('after a switch of the household', async () => {
      await annWasHere();
      void get(ACCOUNTS).catch(() => undefined);
      await settle();
      const late = http().expectOne(ACCOUNTS);
      const done = TestBed.inject(HouseholdsService).switchTo(PRIVATE_ID);
      await answerCsrf();
      const preferences = { ...A.preferences, activeHouseholdId: PRIVATE_ID };
      http().expectOne('/api/me/preferences').flush(preferences);
      await settle();
      http()
        .expectOne('/api/auth/me')
        .flush({ ...A, activeHouseholdId: PRIVATE_ID });
      await done;
      late.flush([accountInfo({ name: 'Late' })]);
      const kept = await onDevice();
      expect(kept).not.toContain('Late');
      expect(kept).not.toContain('Holiday money');
      expect(kept).toContain('Ann');
    });
  });

  it('works as before where the browser refuses its database', async () => {
    await withoutDatabases(async () => {
      openApp();
      await startSession({}, A);
      await readAccounts('Holiday money');
      expect(names()).toEqual(['Holiday money']);
      const asked = get(ACCOUNTS).catch((error: unknown) => error);
      await noAnswer(ACCOUNTS);
      expect(await asked).toBeInstanceOf(ApiError);
      openApp();
      await startOffline();
      expect(session().unavailable()).toBe(true);
    });
  });
});
