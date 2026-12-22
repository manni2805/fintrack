import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type AdminStatus, ErrorCode } from '@fintrack/shared';
import {
  STATUS_URL,
  adminMe,
  adminStatus,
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

const NOW = new Date(2026, 11, 22, 12, 0);
const MAIL = { server: 'smtp.example.org:587', sender: 'fintrack@example.org' };
const SET_UP = adminStatus({
  localMfa: 'required',
  mail: MAIL,
  lastRatesRunAt: new Date(2026, 11, 22, 7, 22).toISOString(),
});

describe('S34 status', () => {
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
    const addresses = [...page(root).querySelectorAll('.ft-address-row [pnValue]')];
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
