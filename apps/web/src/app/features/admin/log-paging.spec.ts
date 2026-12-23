import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import {
  LOG_URL,
  USERS_URL,
  logEntry,
  logPage,
  openAdmin,
  readAgainNow,
  refuseAdmin,
} from '../../../testing/admin';
import { withoutLoadingStates } from '../../../testing/loading-states';
import { noAnswer } from '../../../testing/offline';
import {
  LEVEL_1,
  button,
  click,
  failWith,
  focused,
  http,
  provideTestApp,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { Connectivity } from '../../core/network/connectivity';

/** Entry `n`, the newest first: one hour older than the one before. */
const entry = (n: number) =>
  logEntry({
    id: `88888888-8888-4888-8888-${String(n).padStart(12, '0')}`,
    occurredAt: new Date(2026, 11, 22, 11 - n).toISOString(),
    subject: { id: `66666666-6666-4666-8666-${String(n).padStart(12, '0')}`, name: `Person ${n}` },
  });
const entries = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => entry(from + i));
const after = (cursor: string) => `${LOG_URL}?cursor=${cursor}`;

describe('S35 log: more entries', () => {
  withoutLoadingStates();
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

  const people = (root: HTMLElement) =>
    [...root.querySelectorAll('.ft-log-row .pn-row-sub')].map(textOf);
  const names = (from: number, to: number) => entries(from, to).map(({ subject }) => subject?.name);
  const row = (root: HTMLElement, n: number) =>
    root.querySelectorAll<HTMLElement>('.ft-log-row button')[n - 1];

  async function open(nextCursor: string | null = 'c1') {
    const opened = await openAdmin('/admin/log');
    http()
      .expectOne(LOG_URL)
      .flush(logPage(entries(1, 3), nextCursor));
    await opened.refresh();
    const { root, refresh } = opened;
    const more = async () => {
      button(root, 'Show more')!.focus();
      click(root, 'Show more');
      await refresh();
    };
    return { ...opened, more };
  }

  it('adds the next entries, and gives the first of them the focus', async () => {
    const { root, refresh, more } = await open();
    await more();
    http()
      .expectOne(after('c1'))
      .flush(logPage(entries(4, 5), 'c2'));
    await refresh();
    expect(people(root)).toEqual(names(1, 5));
    expect(document.activeElement).toBe(row(root, 4));
    await more();
    http()
      .expectOne(after('c2'))
      .flush(logPage(entries(6, 6)));
    await refresh();
    expect(people(root)).toEqual(names(1, 6));
    expect(document.activeElement).toBe(row(root, 6));
    expect(button(root, 'Show more')).toBeUndefined();
  });

  it('continues the day of the last entry instead of beginning it again', async () => {
    const { root, refresh, more } = await open();
    await more();
    http()
      .expectOne(after('c1'))
      .flush(logPage(entries(4, 14)));
    await refresh();
    expect([...root.querySelectorAll('.pn-list-head')].map(textOf)).toEqual(['Today', 'Yesterday']);
  });

  it('has nothing more to show at the end', async () => {
    const { root } = await open(null);
    expect(button(root, 'Show more')).toBeUndefined();
  });

  it('shows an entry once, and keeps the focus if nothing new came', async () => {
    const { root, refresh, more } = await open();
    await more();
    http()
      .expectOne(after('c1'))
      .flush(logPage(entries(2, 3), 'c2'));
    await refresh();
    expect(people(root)).toEqual(names(1, 3));
    expect(focused()).toBe('Show more');
  });

  it('sends one request, however often it is pressed', async () => {
    const { root, refresh } = await open();
    const more = button(root, 'Show more')!;
    more.click();
    more.click();
    await refresh();
    http().expectOne(after('c1')).flush(logPage([]));
  });

  it('keeps what is there after a failure, and tries again at its place', async () => {
    const { root, refresh, more } = await open();
    await more();
    failWith(after('c1'), 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(people(root)).toEqual(names(1, 3));
    expect(button(root, 'Show more')).toBeUndefined();
    const problem = root.querySelector('ft-load-problem')!;
    expect(row(root, 3)!.compareDocumentPosition(problem)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(focused()).toBe('Retry');
    click(root, 'Retry');
    await refresh();
    http()
      .expectOne(after('c1'))
      .flush(logPage(entries(4, 4)));
    await refresh();
    expect(people(root)).toEqual(names(1, 4));
    expect(document.activeElement).toBe(row(root, 4));
    expect(root.querySelector('ft-load-problem')).toBeNull();
  });

  it('says so if the next entries cannot be reached, and offers them again later', async () => {
    const { root, refresh, more } = await open();
    await more();
    await noAnswer(after('c1'));
    await refresh();
    expect(people(root)).toEqual(names(1, 3));
    expect(textOf(root.querySelector('.ft-page'))).toContain(
      'Not available offline Administration is only available online.',
    );
    TestBed.inject(Connectivity).reached();
    await refresh();
    http()
      .expectOne(LOG_URL)
      .flush(logPage(entries(1, 3), 'c1'));
    await refresh();
    expect(button(root, 'Show more')).toBeDefined();
  });

  it('cannot show more offline, and says why', async () => {
    const { root, refresh } = await open();
    TestBed.inject(Connectivity).lost();
    await refresh();
    const more = button(root, 'Show more')!;
    expect(more.disabled).toBe(true);
    expect(textOf(document.getElementById(more.getAttribute('aria-describedby')!))).not.toBe('');
  });

  it('reads as many again as are there', async () => {
    const { root, refresh, more } = await open();
    await more();
    http()
      .expectOne(after('c1'))
      .flush(logPage(entries(4, 6), 'c2'));
    await refresh();
    readAgainNow();
    await refresh();
    http()
      .expectOne(LOG_URL)
      .flush(logPage(entries(0, 2), 'd1'));
    await refresh();
    expect(people(root)).toEqual(names(1, 6));
    http()
      .expectOne(after('d1'))
      .flush(logPage(entries(3, 5), 'd2'));
    await refresh();
    expect(people(root)).toEqual(names(0, 5));
    expect(button(root, 'Show more')).toBeDefined();
  });

  it('drops an answer that comes after the list was read again', async () => {
    const { root, refresh, more } = await open();
    await more();
    readAgainNow();
    await refresh();
    http()
      .expectOne(LOG_URL)
      .flush(logPage(entries(7, 9), 'x1'));
    await refresh();
    http()
      .expectOne(after('c1'))
      .flush(logPage(entries(4, 4)));
    await refresh();
    expect(people(root)).toEqual(names(7, 9));
    expect(button(root, 'Show more')).toBeDefined();
  });

  it('closes when the API says that the role is gone', async () => {
    const { root, refresh, more } = await open();
    await more();
    await refuseAdmin(after('c1'), refresh);
    expect(textOf(root.querySelector('.ft-page'))).toContain('No access');
    expect(document.activeElement).toBe(root.querySelector(`ft-page-header :is(${LEVEL_1})`));
  });
});
