import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type AdminLogAction, type AdminLogEntry, ErrorCode } from '@fintrack/shared';
import {
  LOG_URL,
  USERS_URL,
  adminMe,
  logEntry,
  logPage,
  openAdmin,
  readAgainNow,
  refuseAdmin,
} from '../../../testing/admin';
import { noAnswer } from '../../../testing/offline';
import {
  LEVEL_1,
  button,
  click,
  failWith,
  http,
  me,
  provideTestApp,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { Connectivity } from '../../core/network/connectivity';

const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).toISOString();
const id = (n: number) => `88888888-8888-4888-8888-${String(n).padStart(12, '0')}`;
const MIA = { id: '66666666-6666-4666-8666-666666666666', name: 'Mia Kraus' };
const ADA = { id: '11111111-1111-4111-8111-111111111111', name: 'Test User' };

const ENTRIES = [
  logEntry({ id: id(1), occurredAt: at(22, 9, 22), action: 'admin.mail.tested', actor: ADA }),
  logEntry({ id: id(2), occurredAt: at(22, 4, 5), action: 'auth.mfa.failed', subject: MIA }),
  logEntry({ id: id(3), occurredAt: at(21, 23, 59), action: 'auth.signIn.failed' }),
  logEntry({ id: id(4), occurredAt: at(20, 7), subject: MIA, actor: MIA }),
  logEntry({
    id: id(5),
    occurredAt: at(13, 7),
    action: 'auth.account.deleted',
    subject: { ...MIA, name: null },
  }),
];

describe('S35 log', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        provideTestApp({ routes }),
        provideFinTrackIcons(),
        { provide: CLOCK, useValue: () => new Date(2026, 11, 22, 12, 0) },
      ],
    }),
  );
  afterEach(() => {
    // The people of the filter have their own tests.
    http().match(USERS_URL);
    http().verify();
  });

  const page = (root: HTMLElement) => root.querySelector<HTMLElement>('.ft-page')!;
  const title = (root: HTMLElement) =>
    root.querySelector<HTMLElement>(`ft-page-header :is(${LEVEL_1})`);
  const rows = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.ft-log-row')];
  /** Every day with its rows, each as “event | person | time”. */
  const days = (root: HTMLElement) =>
    [...page(root).querySelectorAll('pn-list')].map((list) => [
      textOf(list.querySelector('.pn-list-head')),
      ...[...list.querySelectorAll('.pn-row')].map((row) =>
        ['title', 'sub', 'value']
          .map((part) => textOf(row.querySelector(`.pn-row-${part}`)))
          .join(' | '),
      ),
    ]);

  async function open(entries: AdminLogEntry[] = ENTRIES, language: 'de' | 'en' = 'en') {
    const opened = await openAdmin('/admin/log', adminMe(language));
    http().expectOne(LOG_URL).flush(logPage(entries));
    await opened.refresh();
    return opened;
  }

  it('lists the events by day, with the person and the time', async () => {
    const { root } = await open();
    expect(textOf(title(root))).toBe('Log');
    expect(days(root)).toEqual([
      ['Today', 'Test mail sent | Test User | 09:22', 'Wrong code | Mia Kraus | 04:05'],
      ['Yesterday', 'Sign-in failed | Unknown user account | 23:59'],
      ['2 days ago', 'Sign-in | Mia Kraus | 07:00'],
      ['13 December', 'User account deleted | Deleted user account | 07:00'],
    ]);
    expect(textOf(page(root))).toContain(
      'Entries are deleted after 180 days. The log never contains financial data.',
    );
  });

  it('speaks German', async () => {
    const { root } = await open(ENTRIES, 'de');
    expect(textOf(title(root))).toBe('Protokoll');
    expect(days(root)).toEqual([
      ['Heute', 'Test-Mail gesendet | Test User | 09:22', 'Falscher Code | Mia Kraus | 04:05'],
      ['Gestern', 'Anmeldung fehlgeschlagen | Unbekanntes Benutzerkonto | 23:59'],
      ['Vorgestern', 'Anmeldung | Mia Kraus | 07:00'],
      ['13. Dezember', 'Benutzerkonto gelöscht | Gelöschtes Benutzerkonto | 07:00'],
    ]);
  });

  it('marks failed attempts with the warning colour next to the words', async () => {
    const { root } = await open();
    const colours = rows(root).map(
      (row) => row.querySelector<HTMLElement>('.pn-row-icon')!.style.background,
    );
    expect(colours).toEqual(['', 'var(--warning)', 'var(--warning)', '', '']);
  });

  it('cuts neither the event nor the person', async () => {
    const name = 'Langername '.repeat(12).trim();
    const { root } = await open([logEntry({ subject: { ...MIA, name } })]);
    const [row] = rows(root);
    expect(row!.querySelector('.pn-row-title > span')!.className).toBe(
      'ft-row-title-wrap ft-long-name',
    );
    expect(getComputedStyle(row!.querySelector('.pn-row-title > span')!).whiteSpace).toBe('normal');
    const person = getComputedStyle(row!.querySelector('.pn-row-sub')!);
    expect([person.display, person.overflow]).toEqual(['block', 'visible']);
  });

  it('shows the identifier of an action it does not know', async () => {
    const action = 'admin.something.new' as AdminLogAction;
    const { root } = await open([logEntry({ action, occurredAt: at(22, 9), actor: ADA })]);
    expect(days(root)).toEqual([['Today', 'admin.something.new | Test User | 09:00']]);
    expect(root.querySelector('.pn-row-title > span')!.getAttribute('translate')).toBe('no');
  });

  it('says when there is nothing', async () => {
    const { root } = await open([]);
    expect(textOf(root.querySelector('pn-empty-state'))).toBe(
      'No entries No entries match these filters.',
    );
  });

  describe('states', () => {
    it('loads with a skeleton after a second', async () => {
      const { root, refresh } = await openAdmin('/admin/log');
      expect(page(root).querySelector('[aria-busy="true"]')).not.toBeNull();
      await vi.waitFor(
        async () => {
          await refresh();
          expect(page(root).querySelector('pn-skeleton')).not.toBeNull();
        },
        { timeout: 2500 },
      );
      http().expectOne(LOG_URL).flush(logPage(ENTRIES));
    });

    it('says what went wrong, and tries again', async () => {
      const { root, refresh } = await openAdmin('/admin/log');
      failWith(LOG_URL, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      button(root, 'Retry')!.focus();
      click(root, 'Retry');
      await refresh();
      http().expectOne(LOG_URL).flush(logPage(ENTRIES));
      await refresh();
      expect(rows(root)).toHaveLength(5);
      expect(document.activeElement).toBe(title(root));
    });

    it('is closed for everybody else, without a request', async () => {
      const { root } = await openAdmin('/admin/log', me({}, 'en'));
      expect(textOf(page(root))).toContain('No access');
      http().expectNone(LOG_URL);
    });

    it('closes when the API says that the role is gone', async () => {
      const { root, refresh } = await open();
      readAgainNow();
      await refresh();
      await refuseAdmin(LOG_URL, refresh);
      expect(textOf(page(root))).toBe(
        'No access Only the administrator of this instance can see this page.',
      );
    });

    it('is not available offline', async () => {
      const { root, refresh } = await openAdmin('/admin/log');
      await noAnswer(LOG_URL);
      await refresh();
      expect(textOf(page(root))).toContain('Administration is only available online.');
      click(page(root), 'Back');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/admin');
      http().match(() => true);
    });

    it('stays when the connection goes, with the offline line', async () => {
      const { root, refresh } = await open();
      TestBed.inject(Connectivity).lost();
      await refresh();
      expect(textOf(page(root))).toContain('FinTrack can’t be reached');
      expect(rows(root)).toHaveLength(5);
    });
  });
});
