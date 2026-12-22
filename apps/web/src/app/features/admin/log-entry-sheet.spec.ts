import { TestBed } from '@angular/core/testing';
import type { AdminLogAction, AdminLogEntry } from '@fintrack/shared';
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
import { http, provideTestApp, textOf } from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { Connectivity } from '../../core/network/connectivity';

const MIA = { id: '66666666-6666-4666-8666-666666666666', name: 'Mia Kraus' };
const ADA = { id: '11111111-1111-4111-8111-111111111111', name: 'Ada Admin' };
const IPV6 = '2001:0db8:85a3:0000:0000:8a2e:0370:7334';

describe('B37 log entry', () => {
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
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet')!;
  const isOpen = () => document.body.querySelector('[role="dialog"]') !== null;
  const row = (root: HTMLElement) => root.querySelector<HTMLElement>('.ft-log-row button')!;
  const lines = () =>
    [...sheet().querySelectorAll('.pn-row')].map((line) => [
      textOf(line.querySelector('.pn-row-title')),
      textOf(line.querySelector('.pn-row-value')),
    ]);

  /** Opens the sheet of an entry, with the keyboard's way: the row is a button and has the focus. */
  async function open(entry: AdminLogEntry, language: 'de' | 'en' = 'en') {
    const opened = await openAdmin('/admin/log', adminMe(language));
    http()
      .expectOne(LOG_URL)
      .flush(logPage([entry]));
    await opened.refresh();
    row(opened.root).focus();
    row(opened.root).click();
    await opened.refresh();
    return opened;
  }

  it('says everything about a failed sign-in with an unknown address', async () => {
    await open(logEntry({ action: 'auth.signIn.failed', ip: '203.0.113.7' }));
    expect(textOf(sheet().querySelector('.pn-sheet-title'))).toBe('Sign-in failed');
    expect(lines()).toEqual([
      ['Time', 'Yesterday, 12:00'],
      ['User account', 'Unknown user account'],
      ['IP address', '203.0.113.7'],
      ['Identifier', 'auth.signIn.failed'],
    ]);
    // Only “Close”.
    expect(sheet().querySelectorAll('button')).toHaveLength(1);
  });

  it('says who did it in the administration, and leaves out an address that is missing', async () => {
    await open(logEntry({ action: 'auth.mfa.reset', subject: MIA, actor: ADA, origin: 'admin' }));
    expect(lines()).toEqual([
      ['Time', 'Yesterday, 12:00'],
      ['User account', 'Mia Kraus'],
      ['Done by', 'Ada Admin'],
      ['Identifier', 'auth.mfa.reset'],
    ]);
  });

  it('knows the command line, and an account that somebody deleted themselves', async () => {
    const gone = { ...MIA, name: null };
    await open(logEntry({ action: 'auth.mfa.reset', subject: gone, origin: 'cli' }));
    expect(lines().slice(1, 3)).toEqual([
      ['User account', 'Deleted user account'],
      ['Done by', 'Command line'],
    ]);
  });

  it('has no account for an event about none', async () => {
    await open(logEntry({ action: 'admin.mail.tested', actor: ADA }));
    expect(lines().map(([label]) => label)).toEqual(['Time', 'Done by', 'Identifier']);
  });

  describe('sign-up changed', () => {
    const changed = (changes: AdminLogEntry['changes']) =>
      logEntry({ action: 'admin.registration.updated', actor: ADA, changes });

    it('says what the mode was and is', async () => {
      await open(changed({ registrationMode: { from: 'invite', to: 'open' } }));
      expect(lines().slice(2, -1)).toEqual([
        ['Before', 'Invite only'],
        ['Now', 'Open'],
      ]);
    });

    it('says whether household invitations are enough now', async () => {
      await open(changed({ householdInviteSignup: { from: false, to: true } }));
      expect(lines().slice(2, -1)).toEqual([['Household invitations', 'New accounts allowed']]);
    });

    it('says both, in German', async () => {
      await open(
        changed({
          registrationMode: { from: 'open', to: 'closed' },
          householdInviteSignup: { from: true, to: false },
        }),
        'de',
      );
      expect(textOf(sheet().querySelector('.pn-sheet-title'))).toBe('Registrierung geändert');
      expect(lines()).toEqual([
        ['Zeitpunkt', 'Gestern, 12:00 Uhr'],
        ['Ausgeführt von', 'Ada Admin'],
        ['Vorher', 'Offen'],
        ['Jetzt', 'Geschlossen'],
        ['Haushalts-Einladungen', 'Keine neuen Konten'],
        ['Kennung', 'admin.registration.updated'],
      ]);
    });
  });

  it('shows the identifier of an action it does not know as the title', async () => {
    await open(logEntry({ action: 'admin.something.new' as AdminLogAction }));
    expect(textOf(sheet().querySelector('.pn-sheet-title'))).toBe('admin.something.new');
    expect(lines().map(([label]) => label)).toEqual(['Time', 'Identifier']);
  });

  it('has an address and an identifier that can be read whole and stay as they are', async () => {
    await open(logEntry({ subject: MIA, ip: IPV6 }));
    const [ip, identifier] = [...sheet().querySelectorAll('.pn-row-value > [translate]')];
    expect(textOf(ip)).toBe(IPV6);
    expect(ip?.getAttribute('translate')).toBe('no');
    expect(identifier?.getAttribute('translate')).toBe('no');
    expect(identifier?.classList).toContain('ft-log-identifier');
    // It breaks after its dots, and a copy of it is still the identifier.
    const breaks = [...identifier!.querySelectorAll('wbr')];
    expect(breaks.map((each) => each.previousElementSibling?.textContent)).toEqual([
      'auth.',
      'signIn.',
    ]);
    expect(identifier?.textContent).toBe('auth.signIn.succeeded');
    // Text of a row that is no button can be selected.
    expect(sheet().querySelector('button.pn-row')).toBeNull();
  });

  it('closes with Escape and gives the focus back to the row, without a request', async () => {
    const { root, refresh } = await open(logEntry({ subject: MIA }));
    await vi.waitFor(() => expect(sheet().contains(document.activeElement)).toBe(true));
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await vi.waitFor(async () => {
      await refresh();
      expect(isOpen()).toBe(false);
    });
    expect(document.activeElement).toBe(row(root));
  });

  it('stays while the connection is gone and the list is read again', async () => {
    const { refresh } = await open(logEntry({ subject: MIA }));
    TestBed.inject(Connectivity).lost();
    await refresh();
    expect(lines()[1]).toEqual(['User account', 'Mia Kraus']);
    TestBed.inject(Connectivity).reached();
    await refresh();
    http().expectOne(LOG_URL).flush(logPage([]));
    await refresh();
    expect(lines()[1]).toEqual(['User account', 'Mia Kraus']);
  });

  it('goes with the page when the role is gone', async () => {
    const { refresh } = await open(logEntry({ subject: MIA }));
    readAgainNow();
    await refresh();
    await refuseAdmin(LOG_URL, refresh);
    await vi.waitFor(() => expect(isOpen()).toBe(false));
    // It does not come back with the role.
    TestBed.inject(SessionService).updateUser(adminMe().user);
    await refresh();
    http()
      .expectOne(LOG_URL)
      .flush(logPage([logEntry({ subject: MIA })]));
    await refresh();
    expect(isOpen()).toBe(false);
  });
});
