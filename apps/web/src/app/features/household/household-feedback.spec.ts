import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnToast } from '@manni2805/pane/toast';
import { accountInfo, bookingInfo, goalInfo } from '../../../testing/accounts';
import {
  OTHER_ID,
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
import { routes } from '../../app.routes';
import { ApiError } from '../../core/api/api-error';
import { ReloginService } from '../../core/auth/relogin.service';
import { SessionService } from '../../core/auth/session.service';
import { AccountActions } from '../accounts/account-actions';
import { BookingActions } from '../bookings/booking-actions';
import { BookingUndo } from '../bookings/booking-undo';
import { GoalActions } from '../goals/goal-actions';
import { HouseholdActions } from './household-actions';
import { HouseholdFeedback } from './household-feedback';

const account = accountInfo();
const booking = bookingInfo();
const goal = goalInfo();

describe('HouseholdFeedback', () => {
  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideTestApp({ routes }) });
    await startSession({}, withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()]));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  const toasts = () => vi.spyOn(TestBed.inject(PnToast), 'show');

  interface Request {
    method: string;
    url: string;
  }

  /** How the session of a running request can end here. */
  const ends: Record<string, (request: Request) => Promise<void> | void> = {
    'the user signs out': (request) => {
      const running = http().expectOne(request);
      TestBed.inject(SessionService).endLocally();
      expect(running.cancelled).toBe(true);
    },
    'the session has expired and the input is discarded': async (request) => {
      failWith(request, 401, ErrorCode.UNAUTHENTICATED);
      await settle();
      TestBed.inject(ReloginService).discard();
    },
    'somebody else has signed in in another tab': async (request) => {
      failWith(request, 403, ErrorCode.CSRF_INVALID);
      await settle();
      http()
        .expectOne('/api/auth/me')
        .flush(me({ id: OTHER_ID, email: 'other@example.com' }));
    },
  };

  /** Every action that says in a toast why it failed, with the request it sends. */
  const actions: [string, Request, () => Promise<unknown>][] = [
    [
      'deleting a transaction',
      { method: 'DELETE', url: `/api/bookings/${booking.id}` },
      () => TestBed.inject(BookingActions).remove(booking, goal, false),
    ],
    [
      'deleting a goal',
      { method: 'DELETE', url: `/api/goals/${goal.id}` },
      () => TestBed.inject(GoalActions).remove(goal),
    ],
    [
      'deleting an account',
      { method: 'DELETE', url: `/api/accounts/${account.id}` },
      () => TestBed.inject(AccountActions).remove(account),
    ],
    [
      'ignoring the balance check',
      { method: 'POST', url: `/api/accounts/${account.id}/attention/ignore` },
      () => TestBed.inject(AccountActions).ignoreCheck(account),
    ],
    [
      'switching the household',
      { method: 'PATCH', url: '/api/me/preferences' },
      () => TestBed.inject(HouseholdActions).switchTo(SHARED_ID),
    ],
  ];

  describe.each(Object.entries(ends))('%s', (_end, end) => {
    it.each(actions)('says nothing about %s', async (_, request, act) => {
      vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
      const toast = toasts();
      const done = act();
      await settle();
      await answerCsrf();
      await end(request);
      await done;
      await settle();
      expect(toast).not.toHaveBeenCalled();
    });

    it('says nothing more about an undo', async () => {
      const toast = toasts();
      TestBed.inject(BookingUndo).offer(booking, 'Deposit deleted');
      toast.mock.calls[0]?.[1]?.action?.onClick?.();
      await settle();
      await answerCsrf();
      await end({ method: 'POST', url: `/api/bookings/${booking.id}/restore` });
      await settle();
      expect(toast).toHaveBeenCalledOnce();
    });
  });

  it('says nothing when there is no error to tell: another user has taken over', async () => {
    const toast = toasts();
    await TestBed.inject(HouseholdFeedback).failed(null);
    expect(toast).not.toHaveBeenCalled();
  });

  it.each([
    [new ApiError(401, ErrorCode.UNAUTHENTICATED), 'Please sign in again.'],
    [new ApiError(500, null), 'Something went wrong. Try again.'],
  ])('still says why for %s', async (error, text) => {
    const toast = toasts();
    await TestBed.inject(HouseholdFeedback).failed(error);
    expect(toast).toHaveBeenCalledWith(text, { tone: 'danger' });
  });
});
