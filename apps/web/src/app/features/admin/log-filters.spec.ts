import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type AdminUserSummary, ErrorCode } from '@fintrack/shared';
import {
  LOG_URL,
  USERS_URL,
  adminMe,
  logEntry,
  logPage,
  openAdmin,
  readAgainNow,
  userSummary,
} from '../../../testing/admin';
import { noAnswer } from '../../../testing/offline';
import {
  button,
  choose,
  click,
  failWith,
  http,
  provideTestApp,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { Connectivity } from '../../core/network/connectivity';

const id = (n: number) => `66666666-6666-4666-8666-00000000000${n}`;
const USERS = [
  userSummary({ id: id(1), name: 'Zoe Beispiel', email: 'zoe@example.com' }),
  userSummary({ id: id(2), name: 'Mia Kraus', email: 'mia.2@example.com' }),
  userSummary({ id: id(3), name: 'Ömer Muster', email: 'oemer@example.com', deactivated: true }),
  userSummary({ id: id(4), name: 'Mia Kraus', email: 'mia.1@example.com' }),
];
/** An entry about `Person n`. */
const entry = (n: number) =>
  logEntry({
    id: `88888888-8888-4888-8888-00000000000${n}`,
    subject: { id: id(n), name: `Person ${n}` },
  });

describe('S35 log: filters', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideTestApp({ routes }), provideFinTrackIcons()],
    }),
  );
  afterEach(() => http().verify());

  const page = (root: HTMLElement) => root.querySelector<HTMLElement>('.ft-page')!;
  const people = (root: HTMLElement) =>
    [...root.querySelectorAll('.ft-log-row .pn-row-sub')].map(textOf);
  const selects = (root: HTMLElement) => [...root.querySelectorAll('pn-select')];
  const options = (root: HTMLElement, index: number) =>
    [...selects(root)[index]!.querySelectorAll('option')].map(textOf);
  const chosen = (root: HTMLElement) =>
    selects(root).map((select) => textOf(select.querySelector('select')!.selectedOptions[0]));
  const heard = (root: HTMLElement) => textOf(page(root).querySelector('[role="status"]'));

  async function open(users: AdminUserSummary[] | null = USERS, language: 'de' | 'en' = 'en') {
    const opened = await openAdmin('/admin/log', adminMe(language));
    http()
      .expectOne(LOG_URL)
      .flush(logPage([entry(1)], 'c1'));
    if (users) http().expectOne(USERS_URL).flush(users);
    else failWith(USERS_URL, 500, ErrorCode.INTERNAL_ERROR);
    await opened.refresh();
    const filter = async (label: string, option: string) => {
      choose(opened.root, label, option);
      await opened.refresh();
    };
    return { ...opened, filter };
  }

  it('offers the groups of events, and the people by name', async () => {
    const { root } = await open();
    expect(selects(root).map((select) => textOf(select.querySelector('label')))).toEqual([
      'Event',
      'Person',
    ]);
    expect(options(root, 0)).toEqual([
      'All',
      'Sign-ins',
      'Failed attempts',
      'New accounts',
      'Administration',
    ]);
    // Two people with one name are told apart.
    expect(options(root, 1)).toEqual([
      'All',
      'Mia Kraus (mia.1@example.com)',
      'Mia Kraus (mia.2@example.com)',
      'Ömer Muster',
      'Zoe Beispiel',
    ]);
    expect(chosen(root)).toEqual(['All', 'All']);
  });

  it('speaks German', async () => {
    const { root } = await open(USERS, 'de');
    expect(options(root, 0)).toEqual([
      'Alle',
      'Anmeldungen',
      'Fehlversuche',
      'Neue Konten',
      'Administration',
    ]);
    expect(options(root, 1)[0]).toBe('Alle');
  });

  it('filters by event, by person, and by both, always from the newest entry on', async () => {
    const { root, refresh, filter } = await open();
    await filter('Event', 'Failed attempts');
    http()
      .expectOne(`${LOG_URL}?group=failed`)
      .flush(logPage([entry(2)]));
    await refresh();
    expect(people(root)).toEqual(['Person 2']);
    expect(heard(root)).toBe('1 entry shown');
    await filter('Person', 'Zoe Beispiel');
    http()
      .expectOne(`${LOG_URL}?group=failed&userId=${id(1)}`)
      .flush(logPage([]));
    await refresh();
    expect(textOf(root.querySelector('pn-empty-state'))).toBe(
      'No entries No entries match these filters.',
    );
    expect(heard(root)).toBe('No entries');
    await filter('Event', 'All');
    http()
      .expectOne(`${LOG_URL}?userId=${id(1)}`)
      .flush(logPage([entry(3)]));
    await refresh();
    expect(people(root)).toEqual(['Person 3']);
    expect(chosen(root)).toEqual(['All', 'Zoe Beispiel']);
  });

  it.each([
    ['Sign-ins', 'signIn'],
    ['New accounts', 'signUp'],
    ['Administration', 'administration'],
  ])('asks for %s as %s', async (label, group) => {
    const { filter } = await open();
    await filter('Event', label);
    http().expectOne(`${LOG_URL}?group=${group}`);
  });

  it('shows more with the same filters', async () => {
    const { root, refresh, filter } = await open();
    await filter('Event', 'Sign-ins');
    http()
      .expectOne(`${LOG_URL}?group=signIn`)
      .flush(logPage([entry(2)], 'c2'));
    await refresh();
    click(root, 'Show more');
    await refresh();
    http()
      .expectOne(`${LOG_URL}?group=signIn&cursor=c2`)
      .flush(logPage([entry(3)]));
    await refresh();
    expect(people(root)).toEqual(['Person 2', 'Person 3']);
  });

  it('keeps the entries until the new ones are here, and the focus on the filter', async () => {
    const { root, refresh, filter } = await open();
    const select = root.querySelector('select')!;
    select.focus();
    await filter('Event', 'Sign-ins');
    expect(people(root)).toEqual(['Person 1']);
    expect(page(root).getAttribute('aria-busy')).toBe('true');
    expect(button(root, 'Show more')?.disabled).toBe(true);
    http()
      .expectOne(`${LOG_URL}?group=signIn`)
      .flush(logPage([entry(2)]));
    await refresh();
    expect(page(root).getAttribute('aria-busy')).toBeNull();
    expect(document.activeElement).toBe(select);
  });

  it('drops the answer to an older filter', async () => {
    const { root, refresh, filter } = await open();
    await filter('Event', 'Sign-ins');
    await filter('Event', 'Failed attempts');
    http()
      .expectOne(`${LOG_URL}?group=failed`)
      .flush(logPage([entry(2)]));
    await refresh();
    http()
      .expectOne(`${LOG_URL}?group=signIn`)
      .flush(logPage([entry(3)]));
    await refresh();
    expect(people(root)).toEqual(['Person 2']);
  });

  it('drops more entries of an older filter', async () => {
    const { root, refresh, filter } = await open();
    click(root, 'Show more');
    await refresh();
    await filter('Event', 'Sign-ins');
    http()
      .expectOne(`${LOG_URL}?cursor=c1`)
      .flush(logPage([entry(3)]));
    await refresh();
    expect(people(root)).toEqual(['Person 1']);
    http()
      .expectOne(`${LOG_URL}?group=signIn`)
      .flush(logPage([entry(2)]));
    await refresh();
    expect(people(root)).toEqual(['Person 2']);
  });

  it('never shows entries of another filter after a failure', async () => {
    const { root, refresh, filter } = await open();
    await filter('Event', 'Sign-ins');
    failWith(`${LOG_URL}?group=signIn`, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(people(root)).toEqual([]);
    expect(root.querySelector('pn-empty-state')).toBeNull();
    expect(chosen(root)[0]).toBe('Sign-ins');
    click(root, 'Retry');
    await refresh();
    expect(people(root)).toEqual([]);
    http()
      .expectOne(`${LOG_URL}?group=signIn`)
      .flush(logPage([entry(2)]));
    await refresh();
    expect(people(root)).toEqual(['Person 2']);
  });

  it('cannot filter offline', async () => {
    const { root, refresh } = await open();
    TestBed.inject(Connectivity).lost();
    await refresh();
    expect([...root.querySelectorAll('select')].map(({ disabled }) => disabled)).toEqual([
      true,
      true,
    ]);
    expect(people(root)).toEqual(['Person 1']);
  });

  it('says that the entries are missing if the connection goes with the request', async () => {
    const { root, refresh, filter } = await open();
    await filter('Event', 'Sign-ins');
    await noAnswer(`${LOG_URL}?group=signIn`);
    await refresh();
    expect(people(root)).toEqual([]);
    expect(textOf(page(root))).toContain('Not available offline');
    TestBed.inject(Connectivity).reached();
    await refresh();
    http()
      .expectOne(`${LOG_URL}?group=signIn`)
      .flush(logPage([entry(2)]));
    http().expectOne(USERS_URL).flush(USERS);
    await refresh();
    expect(people(root)).toEqual(['Person 2']);
  });

  it('works without the list of people', async () => {
    const { root, refresh, filter } = await open(null);
    expect(options(root, 1)).toEqual(['All']);
    expect(root.querySelector('ft-load-problem')).toBeNull();
    await filter('Event', 'Sign-ins');
    http()
      .expectOne(`${LOG_URL}?group=signIn`)
      .flush(logPage([entry(2)]));
    await refresh();
    expect(people(root)).toEqual(['Person 2']);
  });

  it('shows everybody again if the chosen person is gone', async () => {
    const { root, refresh, filter } = await open();
    await filter('Person', 'Zoe Beispiel');
    http()
      .expectOne(`${LOG_URL}?userId=${id(1)}`)
      .flush(logPage([entry(1)]));
    await refresh();
    readAgainNow();
    await refresh();
    http().expectOne(USERS_URL).flush(USERS.slice(1));
    await refresh();
    http().expectOne(`${LOG_URL}?userId=${id(1)}`);
    http()
      .expectOne(LOG_URL)
      .flush(logPage([entry(2)]));
    await refresh();
    expect(chosen(root)).toEqual(['All', 'All']);
    expect(people(root)).toEqual(['Person 2']);
  });

  it('keeps the filters to itself', async () => {
    const { filter } = await open();
    await filter('Person', 'Zoe Beispiel');
    http().expectOne(`${LOG_URL}?userId=${id(1)}`);
    expect(TestBed.inject(Router).url).toBe('/admin/log');
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(id(1));
  });
});
