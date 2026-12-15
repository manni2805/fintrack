import { HttpClient } from '@angular/common/http';
import type { TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ErrorCode, type MeResponse } from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import {
  CASH_ID,
  GOAL_ID,
  SAVINGS_ID,
  accountInfo,
  bookingInfo,
  goalInfo,
} from '../../../testing/accounts';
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
  problem,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { AccountsService } from '../accounts/accounts.service';
import { RunningWrites } from '../api/running-writes';
import { BookingsService } from '../bookings/bookings.service';
import { GoalsService } from '../goals/goals.service';
import { HouseholdsService } from '../households/households.service';
import { ReloginService } from './relogin.service';
import { SessionService } from './session.service';

const ME = '/api/auth/me';
const ACCOUNTS = `/api/households/${SHARED_ID}/accounts`;
const GOALS = `/api/households/${SHARED_ID}/goals`;
const B_PRIVATE = '55555555-5555-4555-8555-555555555555';

/** Two users of the same shared household, which is the active one of both. */
const A = withHouseholds(me(), [privateSummary(), sharedSummary()], SHARED_ID);
const B = withHouseholds(
  me({ id: '99999999-9999-4999-8999-999999999999', email: 'b@example.com', name: 'B' }),
  [privateSummary({ id: B_PRIVATE }), sharedSummary()],
  SHARED_ID,
);

describe('an answer that arrives after its session has ended', () => {
  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideTestApp({ accounts: 'backend' }) });
    await startSession({}, A);
  });
  afterEach(() => http().verify());

  const session = () => TestBed.inject(SessionService);
  const households = () => TestBed.inject(HouseholdsService);
  const accounts = () => TestBed.inject(AccountsService);

  /** The answer arrives now, unless the app no longer waits for it. */
  async function arrive(request: TestRequest, body: object): Promise<void> {
    if (!request.cancelled) request.flush(body);
    await settle();
  }

  async function signIn(user: MeResponse): Promise<void> {
    const done = session().signIn(user.user.email, 'some password');
    await answerCsrf();
    http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
    await answerCsrf();
    http().expectOne(ME).flush(user);
    await done;
  }

  /** Runs `start` as A and catches its failure, as a page does. */
  function quietly(start: () => Promise<unknown>): void {
    start().catch(() => undefined);
  }

  it('GET /api/auth/me signs nobody in again after the sign-out', async () => {
    quietly(() => session().refresh());
    const late = http().expectOne(ME);
    session().endLocally();
    await arrive(late, A);
    expect(session().user()).toBeNull();
  });

  it('GET /api/auth/me does not replace the user who signed in since', async () => {
    quietly(() => session().refresh());
    const late = http().expectOne(ME);
    session().endLocally();
    await signIn(B);
    await arrive(late, A);
    expect(session().user()?.name).toBe('B');
  });

  it('GET /api/households does not show the next user the households of the last one', async () => {
    quietly(() => households().load());
    const late = http().expectOne('/api/households');
    session().endLocally();
    await arrive(late, [privateSummary(), sharedSummary()]);
    expect(households().households()).toEqual([]);
    await signIn(B);
    expect(
      households()
        .households()
        .map(({ id }) => id),
    ).toEqual([B_PRIVATE, SHARED_ID]);
  });

  it('a change of the profile does not reach the user who signed in since', async () => {
    const patch = TestBed.inject(HttpClient).patch<MeResponse['user']>('/api/me', { name: 'New' });
    quietly(() => firstValueFrom(patch).then((user) => session().updateUser(user)));
    await answerCsrf();
    const late = http().expectOne('/api/me');
    session().endLocally();
    await signIn(B);
    await arrive(late, { ...A.user, name: 'New' });
    expect(session().user()?.name).toBe('B');
  });

  it('a change that nobody waits for no longer counts as running', async () => {
    quietly(() => firstValueFrom(TestBed.inject(HttpClient).patch('/api/me', { name: 'New' })));
    await answerCsrf();
    const late = http().expectOne('/api/me');
    session().endLocally();
    expect(TestBed.inject(RunningWrites).any).toBe(false);
    await arrive(late, {});
  });

  it('a 401 does not ask the user who signed in since to sign in again', async () => {
    quietly(() => session().refresh());
    const late = http().expectOne(ME);
    session().endLocally();
    await signIn(B);
    if (!late.cancelled) {
      late.flush(problem(401, ErrorCode.UNAUTHENTICATED), { status: 401, statusText: 'x' });
    }
    await settle();
    expect(TestBed.inject(ReloginService).open()).toBe(false);
  });

  it('a list is read again for the next user of the household, and only that one counts', async () => {
    quietly(() => accounts().load());
    const late = http().expectOne(ACCOUNTS);
    session().endLocally();
    await signIn(B);
    quietly(() => accounts().load());
    http().expectOne(ACCOUNTS).flush([accountInfo()]);
    await settle();
    await arrive(late, [accountInfo(), accountInfo({ id: CASH_ID, ownedByMe: true })]);
    expect(
      accounts()
        .list()
        ?.map(({ id }) => id),
    ).toEqual([SAVINGS_ID]);
  });

  it('a list is read again when another user took over in another tab', async () => {
    quietly(() => accounts().load());
    const late = http().expectOne(ACCOUNTS);
    quietly(() => session().refresh());
    http().expectOne(ME).flush(B);
    await settle();
    await arrive(late, [accountInfo({ id: CASH_ID, ownedByMe: true })]);
    expect(accounts().list()).toBeNull();
    expect(accounts().error()).toBeNull();
    quietly(() => accounts().load());
    http().expectOne(ACCOUNTS).flush([accountInfo()]);
    await settle();
    expect(
      accounts()
        .list()
        ?.map(({ id }) => id),
    ).toEqual([SAVINGS_ID]);
  });

  it('a switch of the household does not reach a user who took over in another tab', async () => {
    quietly(() => households().switchTo(SHARED_ID));
    await answerCsrf();
    http()
      .expectOne('/api/me/preferences')
      .flush({ ...A.preferences, activeHouseholdId: SHARED_ID });
    await settle();
    const late = http().expectOne(ME);
    quietly(() => session().refresh());
    http()
      .expectOne(ME)
      .flush({ ...B, activeHouseholdId: B_PRIVATE });
    await settle();
    await arrive(late, A);
    expect(session().user()?.name).toBe('B');
    expect(households().activeId()).toBe(B_PRIVATE);
  });

  describe('a booking (B03, B04)', () => {
    const goals = () => TestBed.inject(GoalsService);
    const shared = (name: string) => goalInfo({ householdId: SHARED_ID, name });

    async function load(url: string, answer: object[]): Promise<void> {
      const loading = goals().load();
      http().expectOne(url).flush(answer);
      await loading;
    }

    /** A books into a goal of the shared household; the answer is still on its way. */
    async function book(): Promise<TestRequest> {
      await load(GOALS, [shared('Before')]);
      const body = {
        id: 'b1',
        goalId: GOAL_ID,
        type: 'in' as const,
        amountCents: 1_000,
        bookingDate: '2026-12-15',
        note: null,
      };
      quietly(() => TestBed.inject(BookingsService).create(SHARED_ID, body, shared('Before')));
      await answerCsrf();
      return http().expectOne(`/api/households/${SHARED_ID}/bookings`);
    }
    const answer = { booking: bookingInfo(), goals: [shared('After')], events: [] };
    const names = () =>
      goals()
        .list()
        ?.map(({ name }) => name);

    it('does not reach the goals of the user who signed in since', async () => {
      const late = await book();
      session().endLocally();
      await signIn(B);
      await load(GOALS, []);
      await arrive(late, answer);
      expect(names()).toEqual([]);
    });

    it('does not reach the goals of the household that is active since', async () => {
      const late = await book();
      quietly(() => session().refresh());
      http()
        .expectOne(ME)
        .flush(withHouseholds(me(), [privateSummary(), sharedSummary()], PRIVATE_ID));
      await settle();
      await load(`/api/households/${PRIVATE_ID}/goals`, [goalInfo({ id: 'own', name: 'Own' })]);
      expect(late.cancelled).toBe(false);
      await arrive(late, answer);
      expect(names()).toEqual(['Own']);
    });
  });

  it('the check after 403 CSRF_INVALID signs nobody in, and the change is not sent again', async () => {
    quietly(() => firstValueFrom(TestBed.inject(HttpClient).patch('/api/me', { name: 'New' })));
    await answerCsrf();
    failWith('/api/me', 403, ErrorCode.CSRF_INVALID);
    await settle();
    const late = http().expectOne(ME);
    session().endLocally();
    await arrive(late, B);
    expect(session().user()).toBeNull();
    http().expectNone('/api/auth/csrf');
  });
});
