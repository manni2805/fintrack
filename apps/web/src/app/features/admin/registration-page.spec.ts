import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type AdminInvitation, type AdminRegistration, ErrorCode } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import {
  INVITATIONS_URL,
  REGISTRATION_URL,
  adminMe,
  invitation,
  openAdmin,
  readAgainNow,
  refuseAdmin,
  registration,
  sendChange,
  signInAgain,
} from '../../../testing/admin';
import { noAnswer } from '../../../testing/offline';
import {
  CONFIG,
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
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { Connectivity } from '../../core/network/connectivity';

const NOW = new Date(2026, 11, 22, 12, 0);
const PAGE = '/admin/registration';
const SAVE = { method: 'PATCH', url: REGISTRATION_URL };

describe('S33 sign-up', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        provideTestApp({ routes }),
        provideFinTrackIcons(),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => {
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  const page = (root: HTMLElement) => root.querySelector<HTMLElement>('.ft-page')!;
  const title = (root: HTMLElement) => root.querySelector(`ft-page-header :is(${LEVEL_1})`);
  const radios = (root: HTMLElement) => [
    ...root.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
  ];
  const chosen = (root: HTMLElement) =>
    radios(root)
      .filter(({ checked }) => checked)
      .map(({ value }) => value);
  const choices = (root: HTMLElement) =>
    [...root.querySelectorAll('ft-choice-list pn-list-row')].map((row) =>
      ['.pn-row-title', '.pn-row-sub'].map((part) => textOf(row.querySelector(part))),
    );
  const toggle = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>('button[role="switch"]');
  const isOn = (root: HTMLElement) => toggle(root)?.getAttribute('aria-checked');
  const banner = (root: HTMLElement) => textOf(page(root).querySelector('pn-banner'));
  const mode = () => TestBed.inject(SessionService).config()?.registrationMode;

  /** Answers what the page reads. */
  const answer = (settings: AdminRegistration, invitations: AdminInvitation[] = []) => {
    http().expectOne({ method: 'GET', url: REGISTRATION_URL }).flush(settings);
    http().expectOne({ method: 'GET', url: INVITATIONS_URL }).flush(invitations);
  };

  async function open(
    settings: Partial<AdminRegistration> = {},
    language: 'de' | 'en' = 'en',
    invitations: AdminInvitation[] = [],
  ) {
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    const opened = await openAdmin(PAGE, adminMe(language));
    const { root, refresh } = opened;
    answer(registration(settings), invitations);
    await refresh();
    const choose = async (value: string) => {
      const radio = radios(root).find((each) => each.value === value)!;
      radio.focus();
      radio.click();
      await sendChange();
      await refresh();
    };
    const flip = async () => {
      toggle(root)!.focus();
      toggle(root)!.click();
      await sendChange();
      await refresh();
    };
    return { ...opened, toast, choose, flip };
  }

  describe('what it shows', () => {
    it.each(['open', 'invite', 'closed'] as const)('the mode %s', async (registrationMode) => {
      const { root } = await open({ registrationMode });
      expect(textOf(title(root))).toBe('Sign-up');
      expect(chosen(root)).toEqual([registrationMode]);
      expect(choices(root)).toEqual([
        ['Open', 'Anyone with the address of this FinTrack can create a user account.'],
        ['Invite only', 'New accounts can be created with an invitation link.'],
        ['Closed', 'Even an invitation link doesn’t create a new account.'],
      ]);
      // Has no effect while everybody can sign up.
      expect(toggle(root) !== null).toBe(registrationMode !== 'open');
    });

    it('that a household invitation still works while sign-up is closed', async () => {
      const { root } = await open({ registrationMode: 'closed', householdInviteSignup: true });
      expect(choices(root)[2]).toEqual([
        'Closed',
        'New accounts are only possible with a household invitation.',
      ]);
      expect(isOn(root)).toBe('true');
      expect(textOf(page(root))).toContain('When on, every household member who may invite');
    });

    it('in German', async () => {
      const { root } = await open({ householdInviteSignup: true }, 'de');
      expect(textOf(title(root))).toBe('Registrierung');
      expect(choices(root)).toEqual([
        ['Offen', 'Jede Person mit der Adresse dieses FinTrack kann ein Benutzerkonto erstellen.'],
        ['Nur mit Einladung', 'Neue Konten gibt es mit einem Einladungslink.'],
        ['Geschlossen', 'Neue Konten gibt es nur über Haushalts-Einladungen.'],
      ]);
      expect(textOf(page(root))).toContain('Neue Konten erlauben');
    });

    it('one group with a name, one tab stop and a spoken state', async () => {
      const { root } = await open();
      const group = root.querySelector('[role="radiogroup"]');
      expect(group?.getAttribute('aria-label')).toBe('Who can create a user account?');
      // Native radios of one name: the browser gives them one tab stop, the arrow keys and “checked”.
      expect(new Set(radios(root).map(({ name }) => name)).size).toBe(1);
      expect(toggle(root)?.getAttribute('aria-label')).toBe('Allow new accounts');
    });
  });

  describe('saving', () => {
    it('saves the mode at once, and tells the rest of the app', async () => {
      const { root, refresh, choose, toast } = await open();
      await choose('open');
      const request = http().expectOne(SAVE);
      expect(request.request.body).toEqual({ registrationMode: 'open' });
      request.flush(registration({ registrationMode: 'open' }));
      await refresh();
      http()
        .expectOne('/api/config')
        .flush({ ...CONFIG, registrationMode: 'open' });
      await refresh();
      expect(chosen(root)).toEqual(['open']);
      expect(toggle(root)).toBeNull();
      expect(toast).toHaveBeenCalledWith('Saved', { tone: 'success' });
      expect(mode()).toBe('open');
      expect(document.activeElement).toBe(radios(root)[0]);
    });

    it('saves the switch at once', async () => {
      const { root, refresh, flip, toast } = await open();
      await flip();
      const request = http().expectOne(SAVE);
      expect(request.request.body).toEqual({ householdInviteSignup: true });
      request.flush(registration({ householdInviteSignup: true }));
      await refresh();
      http().expectOne('/api/config').flush(CONFIG);
      expect(isOn(root)).toBe('true');
      expect(toast).toHaveBeenCalledWith('Saved', { tone: 'success' });
      expect(document.activeElement).toBe(toggle(root));
    });

    it.each(['a button', 'a sheet'])(
      'leaves the focus in %s that the user has gone to meanwhile',
      async (where) => {
        const { root, refresh, choose } = await open();
        await choose('open');
        const create = button(root, 'Create invitation')!;
        create.focus();
        if (where === 'a sheet') {
          create.click();
          await refresh();
          await vi.waitFor(() =>
            expect(document.activeElement?.closest('.pn-sheet')).not.toBeNull(),
          );
        }
        const before = document.activeElement;
        http()
          .expectOne(SAVE)
          .flush(registration({ registrationMode: 'open' }));
        await refresh();
        http().expectOne('/api/config').flush(CONFIG);
        await refresh();
        expect(document.activeElement).toBe(before);
      },
    );

    it('takes no second change meanwhile', async () => {
      const { root, refresh, choose } = await open();
      await choose('closed');
      expect(chosen(root)).toEqual(['closed']);
      expect(radios(root).every(({ disabled }) => disabled)).toBe(true);
      expect(toggle(root)?.disabled).toBe(true);
      http()
        .expectOne(SAVE)
        .flush(registration({ registrationMode: 'closed' }));
      await refresh();
      http().expectOne('/api/config').flush(CONFIG);
      expect(radios(root).some(({ disabled }) => disabled)).toBe(false);
    });

    it('goes back to the old value after a failure, and saves on “Retry”', async () => {
      const { root, refresh, choose, toast } = await open();
      await choose('open');
      failWith(SAVE, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(chosen(root)).toEqual(['invite']);
      expect(banner(root)).toContain('Not saved');
      expect(page(root).querySelector('ft-admin-state > *')?.tagName).toBe('PN-BANNER');
      expect(toast).not.toHaveBeenCalled();
      expect(mode()).toBe('invite');

      button(root, 'Retry')!.focus();
      click(root, 'Retry');
      await sendChange();
      await refresh();
      http()
        .expectOne(SAVE)
        .flush(registration({ registrationMode: 'open' }));
      await refresh();
      http().expectOne('/api/config').flush(CONFIG);
      await refresh();
      expect(chosen(root)).toEqual(['open']);
      expect(page(root).querySelector('pn-banner')).toBeNull();
      expect(document.activeElement).toBe(title(root));
    });

    it('turns the switch back after a failure', async () => {
      const { root, refresh, flip } = await open();
      await flip();
      failWith(SAVE, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(isOn(root)).toBe('false');
      expect(banner(root)).toContain('Not saved');
    });

    it.each([
      ['has worked', 'closed', false],
      ['has not worked', 'invite', true],
    ] as const)('asks after a lost answer: it %s', async (_, registrationMode, failed) => {
      const { root, refresh, choose, toast } = await open();
      await choose('closed');
      http().expectOne(SAVE).flush('?', { status: 500, statusText: 'Error' });
      await refresh();
      answer(registration({ registrationMode }));
      await refresh();
      const config = http().match('/api/config');
      expect(config).toHaveLength(failed ? 0 : 1);
      config[0]?.flush({ ...CONFIG, registrationMode });
      expect(chosen(root)).toEqual([registrationMode]);
      expect(banner(root).includes('Not saved')).toBe(failed);
      expect(toast).toHaveBeenCalledTimes(failed ? 0 : 1);
    });

    it('tells the rest of the app once a later read shows that it has worked', async () => {
      const { root, refresh, choose } = await open();
      await choose('closed');
      http().expectOne(SAVE).flush('?', { status: 500, statusText: 'Error' });
      await refresh();
      failWith({ method: 'GET', url: REGISTRATION_URL }, 500, ErrorCode.INTERNAL_ERROR);
      http().expectOne(INVITATIONS_URL).flush([]);
      await refresh();
      expect(textOf(page(root))).toContain('Not saved');
      http().expectNone('/api/config');

      readAgainNow();
      await refresh();
      answer(registration({ registrationMode: 'closed' }));
      await refresh();
      expect(textOf(page(root))).not.toContain('Not saved');
      http()
        .expectOne('/api/config')
        .flush({ ...CONFIG, registrationMode: 'closed' });
      await refresh();
      expect(mode()).toBe('closed');
      http().expectNone(SAVE);
    });

    it.each(['before', 'after'])(
      'tells the rest of the app if the user leaves %s the failed read after a lost answer',
      async (when) => {
        const { refresh, choose } = await open();
        const leave = async () => {
          await TestBed.inject(Router).navigateByUrl('/more');
          await refresh();
        };
        await choose('closed');
        http().expectOne(SAVE).flush('?', { status: 500, statusText: 'Error' });
        await refresh();
        if (when === 'before') await leave();
        failWith({ method: 'GET', url: REGISTRATION_URL }, 500, ErrorCode.INTERNAL_ERROR);
        http().expectOne(INVITATIONS_URL).flush([]);
        await refresh();
        if (when === 'after') await leave();
        http()
          .expectOne('/api/config')
          .flush({ ...CONFIG, registrationMode: 'closed' });
        await refresh();
        expect(mode()).toBe('closed');
      },
    );

    it('sends nothing again by itself after a new sign-in', async () => {
      const { root, refresh, choose } = await open();
      await choose('closed');
      failWith(SAVE, 401, ErrorCode.UNAUTHENTICATED);
      await signInAgain();
      await refresh();
      http().expectNone(SAVE);
      expect(chosen(root)).toEqual(['invite']);
      expect(banner(root)).toContain('You’re signed in again, but nothing has been changed yet.');
    });

    it('reads again what was on its way during the change', async () => {
      const { root, refresh, choose } = await open();
      readAgainNow();
      await refresh();
      const before = http().expectOne({ method: 'GET', url: REGISTRATION_URL });
      const invitationsBefore = http().expectOne(INVITATIONS_URL);
      await choose('closed');
      http()
        .expectOne(SAVE)
        .flush(registration({ registrationMode: 'closed' }));
      await refresh();
      before.flush(registration());
      invitationsBefore.flush([]);
      await refresh();
      expect(chosen(root)).toEqual(['closed']);
      answer(registration({ registrationMode: 'closed' }));
      http().match('/api/config');
    });
  });

  describe('the open invitations', () => {
    const LONG = 'Langernotiztext'.repeat(4);
    const rows = (root: HTMLElement) => [...page(root).querySelectorAll('button.pn-row')];

    it.each(['open', 'invite', 'closed'] as const)('in the mode %s', async (registrationMode) => {
      const { root } = await open({ registrationMode }, 'en', [
        invitation(),
        invitation({ id: 'second', note: null, email: 'lena@example.com' }),
      ]);
      expect(rows(root).map((row) => textOf(row.querySelector('.pn-row-text')))).toEqual([
        'Tim (Fußball)Valid until 27 December',
        'No noteValid until 27 December',
      ]);
      expect(banner(root)).toBe(
        registrationMode === 'closed' ? 'Open invitations don’t work while sign-up is closed.' : '',
      );
    });

    it.each([
      ['open', true],
      ['invite', true],
      ['closed', false],
    ] as const)('says that there are none in the mode %s: %s', async (registrationMode, says) => {
      const { root } = await open({ registrationMode });
      expect(textOf(page(root)).includes('No open invitations')).toBe(says);
      expect(textOf(page(root)).includes('Invitations')).toBe(says);
      expect(button(root, 'Create invitation') !== undefined).toBe(says);
    });

    it('in German, and with a long note that wraps', async () => {
      const { root } = await open({ registrationMode: 'closed' }, 'de', [
        invitation({ note: LONG }),
      ]);
      expect(textOf(rows(root)[0])).toBe(`${LONG}Gültig bis 27. Dezember`);
      const note = rows(root)[0]!.querySelector('.pn-row-title > span')!;
      expect(note.classList).toContain('ft-row-title-wrap');
      expect(note.classList).toContain('ft-long-name');
      expect(banner(root)).toContain('Offene Einladungen gelten nicht');
    });
  });

  describe('states', () => {
    it('is closed for everybody else, without a request', async () => {
      const { root } = await openAdmin(PAGE, me({}, 'en'));
      expect(textOf(page(root))).toBe(
        'No access Only the administrator of this instance can see this page.',
      );
    });

    it('closes when the API says that the role is gone', async () => {
      const { root, refresh, choose } = await open();
      await choose('open');
      await refuseAdmin(SAVE, refresh);
      expect(textOf(page(root))).toContain('No access');
      expect(document.activeElement).toBe(title(root));
    });

    it('says what went wrong, and tries again', async () => {
      const { root, refresh } = await openAdmin(PAGE);
      failWith(REGISTRATION_URL, 500, ErrorCode.INTERNAL_ERROR);
      http().expectOne(INVITATIONS_URL).flush([]);
      await refresh();
      click(root, 'Retry');
      await refresh();
      answer(registration());
      await refresh();
      expect(chosen(root)).toEqual(['invite']);
    });

    it('is not available offline', async () => {
      const { root, refresh } = await openAdmin(PAGE);
      await noAnswer(REGISTRATION_URL);
      http().match(INVITATIONS_URL);
      await refresh();
      expect(textOf(page(root))).toContain('Administration is only available online.');
      click(page(root), 'Back');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/admin');
      http().match(() => true);
    });

    it('stays when the connection goes, and can be changed no more', async () => {
      const { root, refresh } = await open();
      TestBed.inject(Connectivity).lost();
      await refresh();
      expect(textOf(page(root))).toContain('FinTrack can’t be reached');
      expect(radios(root).every(({ disabled }) => disabled)).toBe(true);
      expect(toggle(root)?.disabled).toBe(true);
      expect(button(root, 'Create invitation')?.disabled).toBe(true);
      const hint = root.querySelector('[role="radiogroup"]')?.getAttribute('aria-describedby');
      expect(root.querySelector(`#${hint}`)).not.toBeNull();
    });
  });
});
