import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type AdminUserSummary, type ConfigResponse, ErrorCode } from '@fintrack/shared';
import {
  USERS_URL,
  adminMe,
  openAdmin,
  readAgainNow,
  refuseAdmin,
  userSummary,
} from '../../../testing/admin';
import { noAnswer } from '../../../testing/offline';
import {
  LEVEL_1,
  button,
  click,
  failWith,
  focused,
  http,
  me,
  provideTestApp,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { Connectivity } from '../../core/network/connectivity';

const NOW = new Date(2026, 11, 21, 12, 0);
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 57).toISOString();
const id = (n: number) => `66666666-6666-4666-8666-00000000000${n}`;

const USERS = [
  userSummary({ id: id(1), name: 'Zoe Beispiel', email: 'zoe@example.com', deactivated: true }),
  userSummary({
    id: id(2),
    name: 'Ömer Muster',
    email: 'oemer@example.com',
    lastSignInAt: at(20, 6),
  }),
  userSummary({
    id: id(3),
    name: 'Test User',
    email: 'user@example.com',
    isInstanceAdmin: true,
    mfaEnabled: true,
    lastSignInAt: at(21, 6),
  }),
  userSummary({ id: id(4), name: 'Paul Muster', email: 'paul@example.com' }),
];

describe('S31 users', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        provideTestApp({ routes }),
        provideFinTrackIcons(),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => http().verify());

  const page = (root: HTMLElement) => root.querySelector<HTMLElement>('.ft-page')!;
  const title = (root: HTMLElement) =>
    root.querySelector<HTMLElement>(`ft-page-header :is(${LEVEL_1})`);
  const rows = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('pn-list-row')];
  const names = (root: HTMLElement) =>
    rows(root).map((row) => textOf(row.querySelector('.pn-row-title')));
  const lines = (row: HTMLElement | undefined) =>
    [...(row?.querySelectorAll('.ft-user-line') ?? [])].map(textOf);

  async function open(
    users: AdminUserSummary[] = USERS,
    language: 'de' | 'en' = 'en',
    config: Partial<ConfigResponse> = {},
  ) {
    const opened = await openAdmin('/admin/users', adminMe(language), config);
    http().expectOne(USERS_URL).flush(users);
    await opened.refresh();
    const search = async (text: string) => {
      typeInto(opened.root, 'user-search', text);
      await opened.refresh();
    };
    return { ...opened, search };
  }

  it('lists the users, the active ones first, by name', async () => {
    const { root } = await open();
    expect(textOf(title(root))).toBe('Users');
    expect(names(root)).toEqual(['Ömer Muster', 'Paul Muster', 'Test User', 'Zoe Beispiel']);
  });

  it('says for each of them when they signed in, and what is special', async () => {
    const { root } = await open();
    const [oemer, paul, admin, zoe] = rows(root);
    expect(lines(oemer)).toEqual(['oemer@example.com', 'Signed in yesterday, 06:57']);
    expect(lines(paul)).toEqual(['paul@example.com', 'Never signed in']);
    expect(lines(admin)).toEqual(['user@example.com', 'Signed in today, 06:57 · 2FA on']);
    // It never breaks between the two.
    expect(admin!.textContent).toContain('2FA\u00a0on');
    const badges = (row?: HTMLElement) =>
      [...(row?.querySelectorAll('pn-badge') ?? [])].map(textOf);
    expect(badges(oemer)).toEqual([]);
    expect(badges(admin)).toEqual(['Administrator']);
    expect(badges(zoe)).toEqual(['Deactivated']);
    // The initials say nothing that the name does not.
    expect(oemer?.querySelector('pn-avatar')?.getAttribute('role')).toBeNull();
    expect(textOf(oemer?.querySelector('pn-avatar'))).toBe('ÖM');
  });

  describe('“Invite person”', () => {
    const plus = (root: HTMLElement, label = 'Invite person') =>
      root.querySelector<HTMLButtonElement>(`ft-page-header button[aria-label="${label}"]`);
    const sheet = () => document.body.querySelector('.pn-sheet');

    it.each([
      ['open', true],
      ['invite', true],
      ['closed', false],
    ] as const)('in the mode %s: %s', async (registrationMode, offered) => {
      const { root } = await open(USERS, 'en', { registrationMode });
      expect(plus(root) !== null).toBe(offered);
    });

    it('creates an invitation over the list', async () => {
      const { root, refresh } = await open(USERS, 'de');
      plus(root, 'Person einladen')!.click();
      await refresh();
      expect(textOf(sheet()?.querySelector('.pn-sheet-title'))).toBe('Einladung erstellen');
      expect(TestBed.inject(Router).url).toBe('/admin/users');
      sheet()?.remove();
    });

    it('is not there for somebody else', async () => {
      const { root } = await openAdmin('/admin/users', me({}, 'en'));
      expect(plus(root)).toBeNull();
    });
  });

  it('speaks German', async () => {
    const { root, search } = await open(USERS, 'de');
    expect(textOf(title(root))).toBe('Nutzer');
    expect(lines(rows(root)[0])[1]).toBe('Zuletzt gestern, 06:57 Uhr');
    await search('niemand');
    expect(textOf(root.querySelector('pn-empty-state'))).toBe(
      'Niemand gefunden Zu deiner Suche passt kein Benutzerkonto.',
    );
  });

  it('lets a long name and the last sign-in wrap, and cuts only the address', async () => {
    const { root } = await open([userSummary({ name: 'Langername '.repeat(12).trim() })]);
    const name = root.querySelector('.pn-row-title > span')!;
    expect(name.classList).toContain('ft-row-title-wrap');
    expect(name.classList).toContain('ft-long-name');
    const [address, signIn] = [...root.querySelectorAll('.ft-user-lines > .ft-user-line')];
    expect(getComputedStyle(address!).whiteSpace).toBe('nowrap');
    // Whether somebody has a second factor stands at its end and must never disappear.
    expect(getComputedStyle(signIn!).whiteSpace).not.toBe('nowrap');
    expect(getComputedStyle(signIn!).overflow).not.toBe('hidden');
  });

  describe('search', () => {
    const heard = (root: HTMLElement) => textOf(root.querySelector('.ft-page [role="status"]'));

    it('finds names and addresses without regard to case, and says how many', async () => {
      const { root, search } = await open();
      const input = root.querySelector<HTMLInputElement>('input[type="search"]')!;
      expect(input.getAttribute('aria-label')).toBe('Search users');
      expect(input.placeholder).toBe('Name or email');
      expect(heard(root)).toBe('');
      input.focus();
      await search('MUSTER');
      expect(names(root)).toEqual(['Ömer Muster', 'Paul Muster']);
      expect(heard(root)).toBe('2 users found');
      await search('ÖM');
      expect(names(root)).toEqual(['Ömer Muster']);
      expect(heard(root)).toBe('1 user found');
      await search('zoe@');
      expect(names(root)).toEqual(['Zoe Beispiel']);
      expect(focused()).toBe('user-search');
      await search('');
      expect(rows(root)).toHaveLength(4);
      expect(heard(root)).toBe('');
    });

    it('says when nobody matches', async () => {
      const { root, search } = await open();
      await search('nobody');
      expect(rows(root)).toHaveLength(0);
      expect(textOf(root.querySelector('pn-empty-state'))).toBe(
        'Nobody found No user account matches your search.',
      );
      expect(heard(root)).toBe('Nobody found');
    });

    it('keeps the text to itself', async () => {
      const { search } = await open();
      await search('paul');
      expect(TestBed.inject(Router).url).toBe('/admin/users');
      expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('paul');
    });
  });

  describe('states', () => {
    it('loads with a skeleton after a second', async () => {
      const { root, refresh } = await openAdmin('/admin/users');
      expect(page(root).querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(page(root).querySelector('input')).toBeNull();
      await vi.waitFor(
        async () => {
          await refresh();
          expect(page(root).querySelector('pn-skeleton')).not.toBeNull();
        },
        { timeout: 2500 },
      );
      http().expectOne(USERS_URL).flush(USERS);
    });

    it('says what went wrong, and tries again', async () => {
      const { root, refresh } = await openAdmin('/admin/users');
      failWith(USERS_URL, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      button(root, 'Retry')!.focus();
      click(root, 'Retry');
      await refresh();
      http().expectOne(USERS_URL).flush(USERS);
      await refresh();
      expect(rows(root)).toHaveLength(4);
      expect(document.activeElement).toBe(title(root));
    });

    it('is closed for everybody else, without a request', async () => {
      const { root } = await openAdmin('/admin/users', me({}, 'en'));
      expect(textOf(page(root))).toContain('No access');
      http().expectNone(USERS_URL);
    });

    it('closes when the API says that the role is gone', async () => {
      const { root, refresh } = await open();
      root.querySelector<HTMLElement>('input')!.focus();
      readAgainNow();
      await refresh();
      await refuseAdmin(USERS_URL, refresh);
      expect(textOf(page(root))).toBe(
        'No access Only the administrator of this instance can see this page.',
      );
      expect(document.activeElement).toBe(title(root));
    });

    it('is not available offline', async () => {
      const { root, refresh } = await openAdmin('/admin/users');
      await noAnswer(USERS_URL);
      await refresh();
      expect(textOf(page(root))).toContain('Administration is only available online.');
      click(page(root), 'Back');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/admin');
      http().match(() => true);
    });

    it('stays when the connection goes; the search still works', async () => {
      const { root, refresh, search } = await open();
      TestBed.inject(Connectivity).lost();
      await refresh();
      expect(textOf(page(root))).toContain('FinTrack can’t be reached');
      await search('paul');
      expect(names(root)).toEqual(['Paul Muster']);
    });
  });
});
