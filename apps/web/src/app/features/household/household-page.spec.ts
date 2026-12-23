import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { PnDialog, PnToast } from '@manni2805/pane';
import {
  ErrorCode,
  type HouseholdInvitationInfo,
  type HouseholdMemberInfo,
} from '@fintrack/shared';
import {
  OTHER_ID,
  PRIVATE_ID,
  SHARED_ID,
  answerHousehold,
  answerSwitch,
  detailOf,
  invitationInfo,
  memberInfo,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { loadPages } from '../../../testing/load-pages';
import {
  LEVEL_1,
  answerCsrf,
  button,
  click,
  failWith,
  http,
  me,
  menuInPlace,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { ReloginService } from '../../core/auth/relogin.service';
import { SessionService } from '../../core/auth/session.service';

const OTHER = memberInfo({
  userId: OTHER_ID,
  name: 'Zweite Person',
  email: 'zwei@example.com',
  role: 'member',
  canEdit: false,
});

const sharedUser = (role: 'admin' | 'member' = 'admin') =>
  withHouseholds(
    me({}, 'en'),
    [privateSummary(), sharedSummary({ role, canEdit: role === 'admin' })],
    SHARED_ID,
  );

describe('S13 household', () => {
  loadPages(routes, '', 'household', 'more');
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  async function openShared(
    role: 'admin' | 'member',
    invitations: HouseholdInvitationInfo[] | null,
    others = [OTHER],
    signupAllowed = true,
  ) {
    const page = await openSignedIn('/household', null, sharedUser(role));
    const summary = sharedSummary({ role, canEdit: role === 'admin' });
    const self = memberInfo({ role, canEdit: role === 'admin', email: null });
    await answerHousehold(detailOf(summary), [self, ...others], invitations, signupAllowed);
    await page.refresh();
    return page;
  }

  it('shows the private household with only the user and explains sharing', async () => {
    const { root, refresh } = await openSignedIn('/household');
    await answerHousehold(detailOf(privateSummary()), [memberInfo()]);
    await refresh();
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Household');
    const card = root.querySelector('pn-card');
    expect(textOf(card)).toContain('Private');
    expect(textOf(card)).toContain('Only for you');
    expect(textOf(root.querySelector('.ft-members'))).toContain('Test User (you)');
    expect(textOf(root.querySelector('.ft-members'))).toContain('Manager');
    expect(textOf(root)).toContain('Your private household is only for you.');
    expect(textOf(root)).not.toContain('Invitations');
    // Pane's section header: a level-2 heading in title-2.
    expect([...root.querySelectorAll('pn-section-header h2.t-title-2')].map(textOf)).toEqual([
      'Members',
      'Sharing',
      'General',
    ]);
    http().expectNone(`/api/households/${PRIVATE_ID}/invitations?page=1&pageSize=100`);
  });

  it('opens the tooltip of “More actions” into the window', async () => {
    const { root } = await openShared('member', null);
    expect(root.querySelector('ft-page-header pn-icon-group .pn-tip-start')).not.toBeNull();
  });

  it('shows members with role and permission, and open invitations to admins', async () => {
    const { root } = await openShared('admin', [
      invitationInfo(),
      invitationInfo({
        id: 'a',
        via: 'email',
        email: 'drei@example.com',
        status: 'expired',
        expiresAt: '2026-12-05T08:00:00.000Z',
      }),
      invitationInfo({ id: 'b', status: 'accepted' }),
      invitationInfo({ id: 'c', status: 'revoked' }),
    ]);
    const card = root.querySelector('pn-card');
    expect(textOf(card)).toContain('Wir zwei');
    expect(textOf(card)).toContain('2 members · Manager');
    const members = [...root.querySelectorAll('.ft-members pn-list-row')].map((r) => [
      textOf(r.querySelector('.pn-row-title')),
      textOf(r.querySelector('.pn-row-sub')),
    ]);
    expect(members).toEqual([
      ['Test User (you)', 'Manager'],
      ['Zweite Person', 'Member · View only'],
    ]);
    const invitations = [...root.querySelectorAll('.ft-invitations pn-list-row')].map((r) =>
      textOf(r),
    );
    expect(invitations).toHaveLength(2);
    expect(invitations[0]).toContain('Invitation by link');
    expect(invitations[0]).toContain('Valid until 17 December');
    expect(invitations[0]).toContain('Open');
    expect(invitations[1]).toContain('drei@example.com');
    expect(invitations[1]).toContain('Expired');
  });

  it('shows no invitations and asks for none as a member', async () => {
    const { root } = await openShared('member', null);
    expect(textOf(root)).not.toContain('Invitations');
    expect(textOf(root.querySelector('pn-card'))).toContain('2 members');
    expect(textOf(root.querySelector('pn-card'))).not.toContain('Manager');
  });

  it('switches the household from the card (B17) and shows the new one', async () => {
    const { root, refresh } = await openSignedIn(
      '/household',
      null,
      withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], PRIVATE_ID),
    );
    await answerHousehold(detailOf(privateSummary()), [memberInfo()]);
    await refresh();
    const card = root.querySelector('pn-card');
    [...(card?.querySelectorAll('button') ?? [])]
      .find((b) => textOf(b) === 'Switch household')
      ?.click();
    await refresh();
    http().expectOne('/api/households').flush([privateSummary(), sharedSummary()]);
    await refresh();
    const rows = [...document.querySelectorAll<HTMLElement>('[role="dialog"] pn-list-row')];
    rows[1]?.querySelector('button')?.click();
    await answerCsrf();
    await answerSwitch(sharedUser());
    await refresh();
    await answerHousehold(detailOf(sharedSummary()), [memberInfo(), OTHER], []);
    await refresh();
    expect(textOf(root.querySelector('pn-card'))).toContain('Wir zwei');
  });

  it('opens B22 for a member when the user is a manager, and reads the members again', async () => {
    const { root, refresh } = await openShared('admin', []);
    const rows = [...root.querySelectorAll<HTMLElement>('.ft-members pn-list-row')];
    expect(rows.every((r) => r.querySelector('button.pn-row') !== null)).toBe(true);
    rows[1]?.querySelector<HTMLButtonElement>('button.pn-row')?.click();
    await refresh();
    const sheet = document.querySelector<HTMLElement>('.pn-sheet')!;
    expect(textOf(sheet)).toContain('Zweite Person');
    click(sheet, 'Make manager');
    await answerCsrf();
    http()
      .expectOne({ method: 'PATCH', url: `/api/households/${SHARED_ID}/members/${OTHER_ID}` })
      .flush({ ...OTHER, role: 'admin' });
    await refresh();
    await answerHousehold(
      detailOf(sharedSummary()),
      [memberInfo(), { ...OTHER, role: 'admin' }],
      [],
    );
    await refresh();
    expect(textOf(root.querySelectorAll('.ft-members pn-list-row')[1] ?? null)).toContain(
      'Manager',
    );
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  it('lets a member only look at the member list', async () => {
    const { root } = await openShared('member', null);
    expect(menuInPlace(root)).toBeNull();
    const rows = [...root.querySelectorAll<HTMLElement>('.ft-members pn-list-row')];
    expect(rows.some((r) => r.querySelector('button.pn-row') !== null)).toBe(false);
  });

  describe('More actions', () => {
    const menuItems = async (root: HTMLElement, refresh: () => Promise<void>) => {
      root.querySelector<HTMLButtonElement>('button[aria-label="More actions"]')?.click();
      await refresh();
      return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    };

    it('offers Rename and Create household to an admin', async () => {
      const { root, refresh } = await openShared('admin', []);
      const items = await menuItems(root, refresh);
      expect(items.map((i) => textOf(i))).toEqual(
        expect.arrayContaining(['Rename household', 'Create household']),
      );
    });

    it('offers Invite person to an admin of a shared household only', async () => {
      const { root, refresh } = await openShared('admin', []);
      expect((await menuItems(root, refresh)).map((i) => textOf(i))).toContain('Invite person');
    });

    it('opens B20 and lists the new invitation when it closes', async () => {
      const { root, refresh } = await openShared('admin', []);
      (await menuItems(root, refresh)).find((i) => textOf(i) === 'Invite person')?.click();
      await refresh();
      const sheet = document.querySelector<HTMLElement>('.pn-sheet')!;
      click(sheet, 'Create link');
      await answerCsrf();
      http()
        .expectOne({ method: 'POST', url: `/api/households/${SHARED_ID}/invitations` })
        .flush({ ...invitationInfo(), link: 'https://fintrack.example.test/invitation#token=a' });
      await refresh();
      click(sheet, 'Done');
      await refresh();
      await answerHousehold(detailOf(sharedSummary()), [memberInfo(), OTHER], [invitationInfo()]);
      await refresh();
      expect(root.querySelectorAll('.ft-invitations pn-list-row')).toHaveLength(1);
      document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
    });

    it.each([true, false])(
      'tells B20 whether the invitation allows sign-up: %s',
      async (signupAllowed) => {
        const { root, refresh } = await openShared('admin', [], [OTHER], signupAllowed);
        (await menuItems(root, refresh)).find((i) => textOf(i) === 'Invite person')?.click();
        await refresh();
        const sheet = document.querySelector<HTMLElement>('.pn-sheet')!;
        expect(textOf(sheet).includes('The person needs a user account')).toBe(!signupAllowed);
        sheet.remove();
      },
    );

    it('invites without a hint when the invitations could not be read', async () => {
      const page = await openSignedIn('/household', null, sharedUser());
      const { root, refresh } = page;
      await answerHousehold(detailOf(sharedSummary()), [memberInfo(), OTHER]);
      http()
        .expectOne(`/api/households/${SHARED_ID}/invitations?page=1&pageSize=100`)
        .error(new ProgressEvent('error'));
      await refresh();
      (await menuItems(root, refresh)).find((i) => textOf(i) === 'Invite person')?.click();
      await refresh();
      const sheet = document.querySelector<HTMLElement>('.pn-sheet')!;
      expect(textOf(sheet)).not.toContain('user account');
      expect(button(sheet, 'Create link')).toBeDefined();
      sheet.remove();
    });

    it('opens B21 from an invitation and reads the invitations again', async () => {
      const { root, refresh } = await openShared('admin', [invitationInfo()]);
      root.querySelector<HTMLButtonElement>('.ft-invitations button.pn-row')?.click();
      await refresh();
      const sheet = document.querySelector<HTMLElement>('.pn-sheet')!;
      vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
      click(sheet, 'Revoke');
      await answerCsrf();
      http()
        .expectOne({
          method: 'DELETE',
          url: `/api/households/${SHARED_ID}/invitations/${invitationInfo().id}`,
        })
        .flush(null, { status: 204, statusText: 'No Content' });
      await refresh();
      await answerHousehold(detailOf(sharedSummary()), [memberInfo(), OTHER], []);
      await refresh();
      expect(textOf(root.querySelector('.ft-invitations'))).toContain('No open invitations.');
      document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
    });

    it('offers no Rename to a member', async () => {
      const { root, refresh } = await openShared('member', null);
      const items = (await menuItems(root, refresh)).map((i) => textOf(i));
      expect(items).toContain('Create household');
      expect(items).not.toContain('Rename household');
      expect(items).not.toContain('Invite person');
    });

    it('renames the household through B19 and shows the new name', async () => {
      const { root, refresh } = await openShared('admin', []);
      (await menuItems(root, refresh)).find((i) => textOf(i) === 'Rename household')?.click();
      await refresh();
      const sheet = document.querySelector<HTMLElement>('.pn-sheet')!;
      typeInto(sheet, 'name', 'Wir drei');
      await refresh();
      click(sheet, 'Save name');
      await answerCsrf();
      http()
        .expectOne({ method: 'PATCH', url: `/api/households/${SHARED_ID}` })
        .flush(detailOf(sharedSummary({ name: 'Wir drei' })));
      await settle();
      http().expectOne('/api/auth/me').flush(sharedUser());
      await settle();
      http()
        .expectOne('/api/households')
        .flush([privateSummary(), sharedSummary({ name: 'Wir drei' })]);
      await refresh();
      await answerHousehold(
        detailOf(sharedSummary({ name: 'Wir drei' })),
        [memberInfo(), OTHER],
        [],
      );
      await refresh();
      expect(textOf(root.querySelector('pn-card'))).toContain('Wir drei');
      document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
    });
  });

  describe('leave and dissolve', () => {
    const choose = async (root: HTMLElement, refresh: () => Promise<void>, label: string) => {
      root.querySelector<HTMLButtonElement>('button[aria-label="More actions"]')?.click();
      await refresh();
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
        .find((i) => textOf(i) === label)
        ?.click();
      await refresh();
    };
    const menuLabels = async (root: HTMLElement, refresh: () => Promise<void>) => {
      root.querySelector<HTMLButtonElement>('button[aria-label="More actions"]')?.click();
      await refresh();
      return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((i) => textOf(i));
    };
    const afterwards = async (refresh: () => Promise<void>) => {
      await settle();
      http()
        .expectOne('/api/auth/me')
        .flush(withHouseholds(me({}, 'en'), [privateSummary()]));
      await settle();
      http().expectOne('/api/households').flush([privateSummary()]);
      await refresh();
    };

    const MEMBERS = { method: 'GET', url: `/api/households/${SHARED_ID}/members` };
    /** Before it asks, leaving reads the members again. */
    const chooseLeave = async (
      root: HTMLElement,
      refresh: () => Promise<void>,
      members: HouseholdMemberInfo[],
    ) => {
      await choose(root, refresh, 'Leave household');
      http().expectOne(MEMBERS).flush(members);
      await refresh();
    };

    it('offers neither in the private household', async () => {
      const { root, refresh } = await openSignedIn('/household');
      await answerHousehold(detailOf(privateSummary()), [memberInfo()]);
      await refresh();
      const labels = await menuLabels(root, refresh);
      expect(labels).not.toContain('Leave household');
      expect(labels).not.toContain('Dissolve household');
    });

    it('lets a member leave after confirming, then opens the start page', async () => {
      const { root, refresh } = await openShared('member', null);
      expect(await menuLabels(root, refresh)).not.toContain('Dissolve household');
      const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      await chooseLeave(root, refresh, [memberInfo(), OTHER]);
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Leave “Wir zwei”?',
          text: expect.stringContaining(
            'Your accounts stay in the household without an owner.',
          ) as string,
          confirmLabel: 'Leave household',
        }),
      );
      await answerCsrf();
      http()
        .expectOne({ method: 'POST', url: `/api/households/${SHARED_ID}/leave` })
        .flush(null, { status: 204, statusText: 'No Content' });
      await afterwards(refresh);
      expect(toast).toHaveBeenCalledWith('You left “Wir zwei”', { tone: 'success' });
      expect(TestBed.inject(Router).url).toBe('/');
    });

    it('says that the tax exemption the user shares there goes with them', async () => {
      const { root, refresh } = await openShared('member', null);
      const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(false);
      const shares = 'The others no longer see a tax exemption that you share there.';
      await chooseLeave(root, refresh, [memberInfo(), OTHER]);
      expect(confirm.mock.lastCall?.[0].text).toContain(shares);

      await choose(root, refresh, 'Leave household');
      failWith(MEMBERS, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(confirm.mock.lastCall?.[0].text).toContain(shares);
    });

    it('says that everything is deleted when the last member leaves', async () => {
      const { root, refresh } = await openShared('admin', [], []);
      const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(false);
      await chooseLeave(root, refresh, [memberInfo()]);
      const text = confirm.mock.calls[0]?.[0].text;
      expect(text).toContain('The household and all its data are deleted for good.');
      expect(text).not.toMatch(/invitation|without an owner/);
    });

    it('counts the members as they are now, not as the page showed them', async () => {
      const { root, refresh } = await openShared('admin', []);
      const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(false);
      await chooseLeave(root, refresh, [memberInfo()]);
      expect(confirm.mock.calls[0]?.[0].text).toContain('You are the last member.');
      expect(textOf(root.querySelector('.ft-household-card'))).toContain('1 member');

      await chooseLeave(root, refresh, [memberInfo(), OTHER]);
      expect(confirm.mock.calls[1]?.[0].text).toContain('without an owner');
    });

    it('names the deletion as possible when the members cannot be read', async () => {
      const { root, refresh } = await openShared('admin', []);
      const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(false);
      await choose(root, refresh, 'Leave household');
      failWith(MEMBERS, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      const text = confirm.mock.calls[0]?.[0].text;
      expect(text).toContain('If you are the last member, the household and all its data');
      expect(text).toContain('deleted for good');
    });

    it('asks nothing when FinTrack cannot be reached', async () => {
      const { root, refresh } = await openShared('admin', []);
      const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      await choose(root, refresh, 'Leave household');
      http().expectOne(MEMBERS).error(new ProgressEvent('error'));
      await refresh();
      expect(confirm).not.toHaveBeenCalled();
      expect(toast.mock.calls[0]?.[0]).toContain('once you are online');
    });

    it('asks nothing when the page was left while the members were read', async () => {
      const { root, refresh } = await openShared('admin', []);
      const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(false);
      await choose(root, refresh, 'Leave household');
      const read = http().expectOne(MEMBERS);
      await TestBed.inject(Router).navigateByUrl('/more');
      read.flush([memberInfo()]);
      await refresh();
      expect(confirm).not.toHaveBeenCalled();
    });

    it('says so when the last manager wants to leave (409 LAST_ADMIN)', async () => {
      const { root, refresh } = await openShared('admin', []);
      vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      await chooseLeave(root, refresh, [memberInfo(), OTHER]);
      await answerCsrf();
      failWith(
        { method: 'POST', url: `/api/households/${SHARED_ID}/leave` },
        409,
        ErrorCode.LAST_ADMIN,
      );
      await refresh();
      expect(toast).toHaveBeenCalledWith('Make someone else a manager first.', { tone: 'danger' });
      expect(TestBed.inject(Router).url).toBe('/household');
    });

    it('dissolves the household after a destructive confirmation', async () => {
      const { root, refresh } = await openShared('admin', []);
      const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
      await choose(root, refresh, 'Dissolve household');
      expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ kind: 'destructive' }));
      await answerCsrf();
      http()
        .expectOne({ method: 'DELETE', url: `/api/households/${SHARED_ID}` })
        .flush(null, { status: 204, statusText: 'No Content' });
      await afterwards(refresh);
      expect(TestBed.inject(Router).url).toBe('/');
    });

    it('says nothing when the session ends before the households are read again', async () => {
      const { root, refresh } = await openShared('admin', []);
      vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      await choose(root, refresh, 'Dissolve household');
      await answerCsrf();
      http()
        .expectOne({ method: 'DELETE', url: `/api/households/${SHARED_ID}` })
        .flush(null, { status: 204, statusText: 'No Content' });
      await settle();
      http()
        .expectOne('/api/auth/me')
        .flush(withHouseholds(me({}, 'en'), [privateSummary()]));
      await settle();
      const households = http().expectOne('/api/households');
      TestBed.inject(SessionService).endLocally();
      await refresh();
      expect(households.cancelled).toBe(true);
      expect(toast).not.toHaveBeenCalled();
    });

    describe('when the session has expired (D02)', () => {
      const LEAVE = { method: 'POST', url: `/api/households/${SHARED_ID}/leave` };
      const DISSOLVE = { method: 'DELETE', url: `/api/households/${SHARED_ID}` };

      const EXISTS = 'You’re signed in again. “Wir zwei” still exists.';
      const MEMBER = 'You’re signed in again. You’re still a member of “Wir zwei”.';

      /** Opens S13 as a manager and confirms what `start` chooses. */
      async function confirmed(start: (page: Awaited<ReturnType<typeof openShared>>) => unknown) {
        const page = await openShared('admin', []);
        vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
        const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
        await start(page);
        return { ...page, toast };
      }
      /** The request gets a `401`, and the same user signs in again. */
      async function expire(request: { method: string; url: string }): Promise<void> {
        await answerCsrf();
        failWith(request, 401, ErrorCode.UNAUTHENTICATED);
        await settle();
        const done = TestBed.inject(ReloginService).signIn('my password 123');
        await settle();
        http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
        await answerCsrf('new');
        http().expectOne('/api/auth/me').flush(sharedUser());
        await done;
        await settle();
      }

      it.each([
        ['dissolving', DISSOLVE, 'Dissolve household', null, EXISTS],
        ['leaving as the last member', LEAVE, 'Leave household', [memberInfo()], EXISTS],
        ['leaving as perhaps the last member', LEAVE, 'Leave household', 'unknown', EXISTS],
        ['leaving while others stay', LEAVE, 'Leave household', [memberInfo(), OTHER], MEMBER],
      ] as const)('is not sent again by itself: %s', async (_, request, action, members, text) => {
        const { toast } = await confirmed(async ({ root, refresh }) => {
          await choose(root, refresh, action);
          if (members === 'unknown') failWith(MEMBERS, 500, ErrorCode.INTERNAL_ERROR);
          else if (members)
            http()
              .expectOne(MEMBERS)
              .flush([...members]);
          await refresh();
        });
        await expire(request);
        http().expectNone(request);
        expect(toast).toHaveBeenCalledExactlyOnceWith(text, { tone: 'warning' });
        expect(TestBed.inject(Router).url).toBe('/household');
      });
    });

    it('sends nothing when the confirmation is cancelled or the device is offline', async () => {
      const { root, refresh } = await openShared('admin', []);
      vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(false);
      await choose(root, refresh, 'Dissolve household');
      await settle();
      http().expectNone(`/api/households/${SHARED_ID}`);
    });
  });

  describe('sharing', () => {
    const switches = (root: HTMLElement) => [
      ...root.querySelectorAll<HTMLButtonElement>('.ft-sharing button[role="switch"]'),
    ];

    it('shows the four switches to an admin of a shared household', async () => {
      const { root } = await openShared('admin', []);
      expect(switches(root).map((s) => s.getAttribute('aria-label'))).toEqual([
        'Savings goals',
        'Savings rates',
        'Balances',
        'Tax exemption',
      ]);
      expect(switches(root).every((s) => s.getAttribute('aria-checked') === 'true')).toBe(true);
    });

    it('switches an area off at once (PATCH /api/households/:hid)', async () => {
      const { root, refresh } = await openShared('admin', []);
      switches(root)[0]?.click();
      await answerCsrf();
      const patch = http().expectOne({ method: 'PATCH', url: `/api/households/${SHARED_ID}` });
      expect(patch.request.body).toEqual({ shareGoals: false });
      patch.flush(detailOf(sharedSummary(), { shareGoals: false }));
      await refresh();
      expect(switches(root)[0]?.getAttribute('aria-checked')).toBe('false');
    });

    it('offline: sends nothing, says so and keeps the switch as it was', async () => {
      const { root, refresh } = await openShared('admin', []);
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      await refresh();
      switches(root)[0]?.click();
      await refresh();
      await refresh();
      expect(toast).toHaveBeenCalledWith(
        'You are offline. You can make changes again once you are online.',
        { tone: 'warning' },
      );
      expect(switches(root)[0]?.getAttribute('aria-checked')).toBe('true');
      offline.mockRestore();
      window.dispatchEvent(new Event('online'));
    });

    it('shows no switches to a member', async () => {
      const { root } = await openShared('member', null);
      expect(switches(root)).toHaveLength(0);
      expect(textOf(root)).not.toContain('Sharing');
    });
  });

  describe('time zone (B39)', () => {
    const row = (root: HTMLElement) => root.querySelector('.ft-household-general pn-list-row');
    const texts = (root: HTMLElement) =>
      ['.pn-row-title', '.pn-row-sub'].map((part) => textOf(row(root)?.querySelector(part)));

    it('shows it to an admin, who chooses another one, also in the private household', async () => {
      const { root, refresh } = await openSignedIn('/household', null, me({}, 'de'));
      await answerHousehold(detailOf(privateSummary({ timeZone: 'Asia/Tokyo' })), [memberInfo()]);
      await refresh();
      expect(texts(root)).toEqual(['Zeitzone', 'Tokio, UTC+9']);
      expect(textOf(root)).not.toContain('Nur Verwalter');
      row(root)?.querySelector('button')?.click();
      await refresh();
      const sheet = document.body.querySelector('.pn-sheet');
      expect(textOf(sheet?.querySelector('.pn-sheet-title'))).toBe('Zeitzone');
      expect(sheet?.querySelector<HTMLInputElement>('input:checked')?.value).toBe('Asia/Tokyo');
      sheet?.remove();
    });

    it('shows it to a member, who cannot change it and learns why', async () => {
      const { root } = await openShared('member', null);
      expect(texts(root)).toEqual(['Time zone', expect.stringMatching(/^Berlin, UTC\+[12]$/)]);
      expect(row(root)?.querySelector('button')?.disabled).toBe(true);
      expect(textOf(root)).toContain('Only managers can change it.');
    });

    it('cannot be changed offline', async () => {
      const { root, refresh } = await openShared('admin', []);
      const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      await refresh();
      expect(row(root)?.querySelector('button')?.disabled).toBe(true);
      offline.mockRestore();
      window.dispatchEvent(new Event('online'));
    });
  });

  it('offers to try again when loading fails', async () => {
    const { root, refresh } = await openSignedIn('/household');
    failWith(`/api/households/${PRIVATE_ID}`, 500, ErrorCode.INTERNAL_ERROR);
    http().expectOne(`/api/households/${PRIVATE_ID}/members`).flush([memberInfo()]);
    await refresh();
    const banner = root.querySelector('pn-banner');
    expect(textOf(banner)).toContain('Something went wrong.');
    banner?.querySelector('button')?.click();
    await refresh();
    await answerHousehold(detailOf(privateSummary()), [memberInfo()]);
    await refresh();
    expect(root.querySelector('pn-banner')).toBeNull();
    expect(textOf(root.querySelector('.ft-members'))).toContain('Test User (you)');
  });

  it('leaves the page when the household is gone (404) and reads the households again', async () => {
    const { refresh } = await openSignedIn('/household', null, sharedUser());
    failWith(`/api/households/${SHARED_ID}`, 404, ErrorCode.NOT_FOUND);
    failWith(`/api/households/${SHARED_ID}/members`, 404, ErrorCode.NOT_FOUND);
    await settle();
    http()
      .expectOne('/api/auth/me')
      .flush(withHouseholds(me({}, 'en'), [privateSummary()]));
    await settle();
    http().expectOne('/api/households').flush([privateSummary()]);
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/');
  });
});
