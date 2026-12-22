import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { MeResponse } from '@fintrack/shared';
import {
  NOW,
  accountInfo,
  answerAccountParts,
  bookingInfo,
  goalInfo,
  openAccount,
} from '../../../testing/accounts';
import { answerBooking, openBooking } from '../../../testing/bookings';
import { answerGoalParts, openGoal } from '../../../testing/goals';
import { SHARED_ID, sharedSummary, withHouseholds } from '../../../testing/households';
import { loadPages } from '../../../testing/load-pages';
import { withoutLoadingStates } from '../../../testing/loading-states';
import { notificationInfo, notificationList } from '../../../testing/notifications';
import { http, me, openSignedIn, provideTestApp, settle } from '../../../testing/test-app';
import { FakeWideQuery } from '../../../testing/wide-layout';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';
import { WIDE_LAYOUT_QUERY } from '../../core/layout/wide-layout';
import { BookingLink } from '../bookings/booking-link';

/** The bell in the headers of the pages that got it after S01, S02, S06 and S08. */
describe('Notification bell of the pages', () => {
  loadPages(routes, 'goals', 'goals/:id', 'transactions', 'transactions/:id', 'accounts/:id');
  loadPages(routes, 'household', 'more', 'profile', 'settings', 'notifications');
  withoutLoadingStates();

  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, notifications: notificationList([notificationInfo()]) }),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  const group = (root: ParentNode) =>
    root.querySelector<HTMLElement>('ft-page-header pn-icon-group');
  const bell = (root: ParentNode) =>
    group(root)?.querySelector<HTMLButtonElement>('ft-notification-bell button');
  /** The names of the icons in the header, all without a surface of their own. */
  const icons = (root: ParentNode) => {
    const buttons = [...(group(root)?.querySelectorAll('button') ?? [])];
    expect(buttons.every((button) => button.matches('.pn-icbtn-plain'))).toBe(true);
    return buttons.map((button) => button.getAttribute('aria-label'));
  };
  const label = (root: ParentNode) =>
    group(root)?.querySelector('[role="group"]')?.getAttribute('aria-label') ??
    group(root)?.getAttribute('aria-label');

  const BELL = 'Notifications, 1 unread';
  const viewer = withHouseholds(
    me({}, 'en'),
    [sharedSummary({ role: 'member', canEdit: false })],
    SHARED_ID,
  );
  const shared = { householdId: SHARED_ID };

  describe.each([
    {
      page: 'S03',
      name: 'Savings goal',
      open: (user?: MeResponse) => openGoal(goalInfo(user && shared), {}, user),
      answer: async () => {
        http().expectOne(`/api/goals/${goalInfo().id}`).flush(goalInfo());
        await settle();
        answerGoalParts(goalInfo());
      },
    },
    {
      page: 'S05',
      name: 'Transaction',
      open: (user?: MeResponse) => openBooking(bookingInfo(user && shared), {}, user),
      answer: () => answerBooking(bookingInfo()),
    },
    {
      page: 'S07',
      name: 'Account',
      open: (user?: MeResponse) =>
        openAccount(accountInfo(user && { ...shared, ownedByMe: false }), { user }),
      answer: async () => {
        http().expectOne(`/api/accounts/${accountInfo().id}`).flush(accountInfo());
        await settle();
        answerAccountParts(accountInfo());
      },
      // “View” (B23) is for everybody.
      viewerIcons: [BELL, 'More actions'],
    },
  ])('$page', ({ name, open, answer, viewerIcons = [BELL] }) => {
    it('has the bell before “More actions”', async () => {
      const { root } = await open();
      expect(icons(root)).toEqual([BELL, 'More actions']);
      expect(label(root)).toBe(name);
    });

    it(`has ${viewerIcons.join(' and ')} for a member who may only view`, async () => {
      const { root } = await open(viewer);
      expect(icons(root)).toEqual(viewerIcons);
    });

    it('is where Back on S18 leads, with the focus on the bell', async () => {
      const { root, refresh } = await open();
      const { url } = TestBed.inject(Router);
      bell(root)?.focus();
      bell(root)?.click();
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/notifications');
      root.querySelector<HTMLButtonElement>('ft-page-header button[aria-label="Back"]')?.click();
      await refresh();
      await answer();
      await refresh();
      expect(TestBed.inject(Router).url).toBe(url);
      expect(bell(root)).not.toBeUndefined();
      expect(document.activeElement).toBe(bell(root));
    });
  });

  describe('Back on the page after the way over S18', () => {
    const REACHED = '/goals?show=reached';
    const back = (root: ParentNode) =>
      root.querySelector<HTMLButtonElement>('ft-page-header button[aria-label="Back"]')?.click();
    const answerGoal = async () => {
      http().expectOne(`/api/goals/${goalInfo().id}`).flush(goalInfo());
      await settle();
      answerGoalParts(goalInfo());
    };
    // What the lists read is not part of these tests.
    afterEach(() => http().match(() => true));

    it('leads from S03 to the segment of S02 it was opened from', async () => {
      const { root, refresh } = await openSignedIn('/household');
      http().match(() => true);
      const router = TestBed.inject(Router);
      await router.navigateByUrl(`/goals/${goalInfo().id}`, { state: { goalsUrl: REACHED } });
      await refresh();
      await answerGoal();
      await refresh();
      bell(root)?.click();
      await refresh();
      back(root);
      await refresh();
      await answerGoal();
      await refresh();
      back(root);
      await refresh();
      expect(router.url).toBe(REACHED);
    });

    it('leads from S05 to the list it was opened from', async () => {
      const { root, refresh } = await openSignedIn('/household');
      http().match(() => true);
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/transactions?kind=deposit');
      TestBed.inject(BookingLink).open(bookingInfo().id);
      await settle();
      http().match((request) => !request.url.includes(`/bookings/${bookingInfo().id}`));
      await answerBooking(bookingInfo());
      await refresh();
      bell(root)?.click();
      await refresh();
      back(root);
      await refresh();
      await answerBooking(bookingInfo());
      await refresh();
      back(root);
      await refresh();
      expect(router.url).toBe('/transactions?kind=deposit');
    });
  });

  describe.each([
    { page: 'S13', url: '/household', name: 'Household', others: ['More actions'] },
    { page: 'S14', url: '/more', name: 'More', others: [] },
    { page: 'S15', url: '/profile', name: 'Profile', others: [] },
    { page: 'S16', url: '/settings', name: 'Settings', others: [] },
  ])('$page', ({ url, name, others }) => {
    // What the page reads is not part of these tests.
    afterEach(() => http().match(() => true));

    it.each([
      ['phone', false],
      ['computer', true],
    ])('has the bell first in its header on a %s', async (_, wide) => {
      TestBed.overrideProvider(WIDE_LAYOUT_QUERY, { useValue: new FakeWideQuery(wide) });
      const { root } = await openSignedIn(url);
      expect(icons(root)).toEqual([BELL, ...others]);
      expect(label(root)).toBe(name);
      expect(root.querySelectorAll('ft-notification-bell')).toHaveLength(1);
    });

    it('is where Back on S18 leads, with the focus on the bell', async () => {
      const { root, refresh } = await openSignedIn(url);
      bell(root)?.focus();
      bell(root)?.click();
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/notifications');
      root.querySelector<HTMLButtonElement>('ft-page-header button[aria-label="Back"]')?.click();
      await refresh();
      expect(TestBed.inject(Router).url).toBe(url);
      expect(document.activeElement).toBe(bell(root));
    });
  });
});
