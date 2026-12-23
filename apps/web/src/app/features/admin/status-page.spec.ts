import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type AdminStatus, ErrorCode } from '@fintrack/shared';
import {
  STATUS_URL,
  TEST_MAIL_URL,
  adminMe,
  adminStatus,
  openAdmin,
  readAgainNow,
  refuseAdmin,
  sendChange,
  signInAgain,
} from '../../../testing/admin';
import { loadPages } from '../../../testing/load-pages';
import { showLoadingStates, withoutLoadingStates } from '../../../testing/loading-states';
import { noAnswer } from '../../../testing/offline';
import {
  LEVEL_1,
  button,
  click,
  failWith,
  http,
  me,
  problem,
  provideTestApp,
  settle,
  textOf,
} from '../../../testing/test-app';
import { PnToast } from '@manni2805/pane/toast';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { Connectivity } from '../../core/network/connectivity';

const NOW = new Date(2026, 11, 22, 12, 0);
const MAIL = { server: 'smtp.example.org:587', sender: 'fintrack@example.org' };
const SET_UP = adminStatus({
  localMfa: 'required',
  mail: MAIL,
  lastRatesRunAt: new Date(2026, 11, 22, 7, 22).toISOString(),
});

describe('S34 status', () => {
  loadPages(routes, 'admin', 'admin/status');
  withoutLoadingStates();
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
  /** Title, variable and value of every row. */
  const rows = (root: HTMLElement) =>
    [...page(root).querySelectorAll('pn-list-row')].map((row) =>
      ['title', 'sub', 'value'].map((part) => textOf(row.querySelector(`.pn-row-${part}`))),
    );
  const banner = (root: HTMLElement, tone: string) =>
    textOf(page(root).querySelector(`.pn-banner-${tone}`));

  async function open(status: AdminStatus = SET_UP, language: 'de' | 'en' = 'en') {
    const opened = await openAdmin('/admin/status', adminMe(language));
    http().expectOne(STATUS_URL).flush(status);
    await opened.refresh();
    return opened;
  }

  it('shows how FinTrack is set up, and which variable changes it', async () => {
    const { root } = await open();
    expect(textOf(title(root))).toBe('Status');
    expect(textOf(page(root).querySelector('p'))).toBe(
      'Change settings that show a variable name in your .env. Then run “docker compose up -d”.',
    );
    expect(rows(root)).toEqual([
      ['Local sign-in', '', 'On'],
      ['Two-factor sign-in', 'AUTH_LOCAL_MFA', 'Required'],
      ['Server', 'SMTP_HOST', 'smtp.example.org:587'],
      ['Sender', 'SMTP_FROM', 'fintrack@example.org'],
      ['Address of the instance', 'APP_URL', 'fintrack.example.org'],
      ['Your detected address', '', '192.168.1.23'],
      ['PostgreSQL', '', 'Connected'],
      ['Size of the database', '', '48 MB'],
      ['Savings rates last executed', '', 'Today, 07:22'],
    ]);
    expect(
      [...page(root).querySelectorAll('.pn-list-head:not(:empty), .pn-section-title')].map(textOf),
    ).toEqual(['Sign-in', 'Mail', 'Network', 'Database and jobs']);
    expect([...page(root).querySelectorAll('.pn-list-foot:not(:empty)')].map(textOf)).toEqual([
      'If your address is wrong, your reverse proxy is missing in TRUSTED_PROXIES.',
      'FinTrack does not create backups itself. Back up the database regularly; the documentation explains how.',
    ]);
    expect(page(root).querySelector('pn-banner')).toBeNull();
    // Only to look at.
    expect(page(root).querySelector('.pn-list button')).toBeNull();
    expect(textOf(page(root).querySelector('#ft-test-mail-to'))).toBe('Goes to user@example.com.');
  });

  it('speaks German', async () => {
    const { root } = await open(SET_UP, 'de');
    expect(textOf(page(root).querySelector('p'))).toBe(
      'Einstellungen mit Variablennamen änderst du in deiner .env. Danach führst du „docker compose up -d“ aus.',
    );
    expect(rows(root)).toEqual([
      ['Lokale Anmeldung', '', 'An'],
      ['Zwei-Faktor-Anmeldung', 'AUTH_LOCAL_MFA', 'Pflicht'],
      ['Server', 'SMTP_HOST', 'smtp.example.org:587'],
      ['Absender', 'SMTP_FROM', 'fintrack@example.org'],
      ['Adresse der Instanz', 'APP_URL', 'fintrack.example.org'],
      ['Deine erkannte Adresse', '', '192.168.1.23'],
      ['PostgreSQL', '', 'Verbunden'],
      ['Größe der Datenbank', '', '48 MB'],
      ['Sparraten zuletzt ausgeführt', '', 'Heute, 07:22 Uhr'],
    ]);
  });

  it.each([
    ['en', 'Optional', 'Never', 'Mail is not set up', 'IP check has no effect'],
    ['de', 'Freiwillig', 'Noch nie', 'Mail ist nicht eingerichtet', 'IP-Prüfung wirkungslos'],
  ] as const)(
    'says what is not set up, what is wrong and what has not run yet (%s)',
    async (language, optional, never, noMail, noCheck) => {
      const { root } = await open(adminStatus({ clientAddressIsGateway: true }), language);
      const values = rows(root).map(([, , value]) => value);
      expect(values[1]).toBe(optional);
      expect(values.at(-1)).toBe(never);
      expect(rows(root)).toHaveLength(7);
      expect(textOf(page(root))).not.toContain('SMTP');
      expect(page(root).querySelector('[pnButton]')).toBeNull();
      expect(banner(root, 'info')).toContain(noMail);
      expect(banner(root, 'warning')).toContain(noCheck);
    },
  );

  it('keeps a port and an IPv6 address, and lets nobody translate names and addresses', async () => {
    const { root } = await open(
      adminStatus({
        appUrl: 'https://fintrack.example.org:8443',
        clientAddress: '2001:db8:85a3::8a2e:370:7334',
      }),
    );
    const addresses = [...page(root).querySelectorAll('[pnValue][translate]')];
    expect(addresses.map(textOf)).toEqual([
      'fintrack.example.org:8443',
      '2001:db8:85a3::8a2e:370:7334',
    ]);
    const names = [...page(root).querySelectorAll('code')];
    expect(names.map(textOf)).toEqual([
      '.env',
      'docker compose up -d',
      'AUTH_LOCAL_MFA',
      'APP_URL',
      'TRUSTED_PROXIES',
    ]);
    for (const element of [...addresses, ...names]) {
      expect(element.getAttribute('translate')).toBe('no');
    }
  });

  it('leads back to the administration', async () => {
    const { root, refresh } = await open();
    root.querySelector<HTMLElement>('ft-page-header button[aria-label="Back"]')!.click();
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/admin');
    http().match(() => true);
  });

  describe('test mail', () => {
    const SEND = 'Send me a test mail';
    const shown = () => TestBed.inject(PnToast).current();
    const toast = () => vi.waitFor(() => expect(shown()).not.toBeNull()).then(() => shown()!);

    async function press(language: 'de' | 'en' = 'en') {
      const opened = await open(SET_UP, language);
      const send = button(opened.root, language === 'en' ? SEND : 'Test-Mail an mich senden')!;
      send.focus();
      send.click();
      await sendChange();
      return { ...opened, send };
    }

    it('says that it was sent, and keeps the focus', async () => {
      const { refresh, send } = await press();
      http().expectOne(TEST_MAIL_URL).flush(null);
      await refresh();
      expect(await toast()).toMatchObject({
        message: 'Test mail sent. Check your inbox.',
        tone: 'success',
      });
      expect(document.activeElement).toBe(send);
    });

    it('leaves the focus where the user has put it meanwhile', async () => {
      const { root, refresh } = await press();
      const back = root.querySelector<HTMLElement>('ft-page-header button[aria-label="Back"]')!;
      back.focus();
      http().expectOne(TEST_MAIL_URL).flush(null);
      await refresh();
      await toast();
      expect(document.activeElement).toBe(back);
    });

    it('shows that it runs, and sends no second one meanwhile', async () => {
      showLoadingStates();
      const { refresh, send } = await press();
      send.click();
      await vi.waitFor(async () => {
        await refresh();
        expect(send.getAttribute('aria-busy')).toBe('true');
      });
      send.click();
      await sendChange();
      // Fails if there were two.
      http().expectOne(TEST_MAIL_URL).flush(null);
      await vi.waitFor(async () => {
        await refresh();
        expect(send.disabled).toBe(false);
      });
      expect(document.activeElement).toBe(send);
    });

    it.each([
      ['en', 'The test mail didn’t reach the mail server. Check the SMTP values.'],
      ['de', 'Die Test-Mail kam nicht beim Mailserver an. Prüf die SMTP-Werte.'],
    ] as const)('says that the mail server did not take it (%s)', async (language, message) => {
      const { refresh } = await press(language);
      failWith(TEST_MAIL_URL, 503, ErrorCode.MAIL_DELIVERY_FAILED);
      await refresh();
      expect(await toast()).toMatchObject({ message, tone: 'warning' });
    });

    it('says how long to wait after too many', async () => {
      const { refresh } = await press();
      failWith(TEST_MAIL_URL, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '1800' } });
      await refresh();
      expect((await toast()).message).toBe('Too many attempts. Try again in 30 minutes.');
    });

    it('reads the page again if mail is off by now', async () => {
      const { root, refresh } = await press();
      failWith(TEST_MAIL_URL, 409, ErrorCode.MAIL_DISABLED);
      await settle();
      http().expectOne(STATUS_URL).flush(adminStatus());
      await refresh();
      expect(banner(root, 'info')).toContain('Mail is not set up');
      expect(button(root, SEND)).toBeUndefined();
      expect(document.activeElement).toBe(title(root));
      expect(shown()).toBeNull();
    });

    it.each(['no network', 504] as const)(
      'does not know whether it was sent without an answer (%s)',
      async (how) => {
        const { refresh } = await press();
        await noAnswer(TEST_MAIL_URL, how);
        await refresh();
        expect(await toast()).toMatchObject({
          message:
            'No answer from FinTrack. The test mail may have been sent. Check your inbox before you try again.',
          tone: 'warning',
        });
        http().expectNone(TEST_MAIL_URL);
      },
    );

    it('is not sent by itself after signing in again', async () => {
      const { refresh } = await press();
      failWith(TEST_MAIL_URL, 401, ErrorCode.UNAUTHENTICATED);
      await signInAgain();
      await refresh();
      expect((await toast()).message).toBe(
        'You’re signed in again, but the test mail hasn’t been sent.',
      );
      http().expectNone(TEST_MAIL_URL);
    });

    it('closes the page when the role is gone', async () => {
      const { root, refresh } = await press();
      await refuseAdmin(TEST_MAIL_URL, refresh);
      expect(textOf(page(root))).toContain('No access');
      expect(shown()).toBeNull();
    });

    it('sends no second one after leaving the page and coming back', async () => {
      const { root, refresh } = await press();
      const request = http().expectOne(TEST_MAIL_URL);
      root.querySelector<HTMLElement>('ft-page-header button[aria-label="Back"]')!.click();
      await refresh();
      await TestBed.inject(Router).navigateByUrl('/admin/status');
      await refresh();
      http().expectOne(STATUS_URL).flush(SET_UP);
      await refresh();
      button(root, SEND)!.click();
      await sendChange();
      http().expectNone(TEST_MAIL_URL);

      request.flush(null);
      await refresh();
      button(root, SEND)!.click();
      await sendChange();
      http().expectOne(TEST_MAIL_URL).flush(null);
      await refresh();
      http().match(() => true);
    });

    it('says how it ended when the page has been left', async () => {
      const { root, refresh } = await press();
      const request = http().expectOne(TEST_MAIL_URL);
      root.querySelector<HTMLElement>('ft-page-header button[aria-label="Back"]')!.click();
      await refresh();
      request.flush(problem(503, ErrorCode.MAIL_DELIVERY_FAILED), {
        status: 503,
        statusText: 'Error',
      });
      await refresh();
      expect((await toast()).tone).toBe('warning');
      http().match(() => true);
    });

    it('is not possible offline, which the line above explains', async () => {
      const { root, refresh } = await open();
      TestBed.inject(Connectivity).lost();
      await refresh();
      const send = button(root, SEND)!;
      expect(send.disabled).toBe(true);
      const hint = root.querySelector(`#${send.getAttribute('aria-describedby')}`);
      expect(textOf(hint)).toContain('You can make changes again once FinTrack answers.');
    });
  });

  describe('states', () => {
    it('says what went wrong, and tries again', async () => {
      const { root, refresh } = await openAdmin('/admin/status');
      failWith(STATUS_URL, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      button(root, 'Retry')!.focus();
      click(root, 'Retry');
      await refresh();
      http().expectOne(STATUS_URL).flush(SET_UP);
      await refresh();
      expect(rows(root)).toHaveLength(9);
      expect(document.activeElement).toBe(title(root));
    });

    it('is closed for everybody else, without a request', async () => {
      const { root } = await openAdmin('/admin/status', me({}, 'en'));
      expect(textOf(page(root))).toContain('No access');
      http().expectNone(STATUS_URL);
    });

    it('closes when the API says that the role is gone', async () => {
      const { root, refresh } = await open();
      readAgainNow();
      await refresh();
      await refuseAdmin(STATUS_URL, refresh);
      expect(textOf(page(root))).toBe(
        'No access Only the administrator of this instance can see this page.',
      );
    });

    it('is not available offline', async () => {
      const { root, refresh } = await openAdmin('/admin/status');
      await noAnswer(STATUS_URL);
      await refresh();
      expect(textOf(page(root))).toContain('Administration is only available online.');
    });

    it('stays when the connection goes', async () => {
      const { root, refresh } = await open();
      TestBed.inject(Connectivity).lost();
      await refresh();
      expect(textOf(page(root))).toContain('FinTrack can’t be reached');
      expect(rows(root)).toHaveLength(9);
    });
  });
});
