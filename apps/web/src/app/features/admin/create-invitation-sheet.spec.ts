import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type RegistrationMode } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import {
  INVITATIONS_URL,
  REGISTRATION_URL,
  OVERVIEW_URL,
  adminMe,
  adminOverview,
  invitation,
  openAdmin,
  refuseAdmin,
  registration,
  sendChange,
  signInAgain,
} from '../../../testing/admin';
import { expectLabelsToWrap, keptByBrowser, mfaStatus } from '../../../testing/mfa';
import {
  button,
  click,
  failWith,
  field,
  fieldOf,
  focused,
  http,
  provideTestApp,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/auth/session.service';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { Connectivity } from '../../core/network/connectivity';

const CREATE = { method: 'POST', url: INVITATIONS_URL };
const LINK = 'https://fintrack.example/invitation#token=abcdefghijklmnopqrstuvwxyz0123456789';
const CREATED = { id: invitation().id, link: LINK, expiresAt: invitation().expiresAt };

describe('B35 create invitation', () => {
  let writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;
  beforeEach(() => {
    writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    TestBed.configureTestingModule({
      providers: [provideTestApp({ routes }), provideFinTrackIcons()],
    });
  });
  afterEach(() => {
    http().verify();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'clipboard');
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet')!;
  const sheetTitle = () => textOf(sheet().querySelector('.pn-sheet-title'));
  const isClosed = () => vi.waitFor(() => expect(sheet()).toBeNull(), { timeout: 2000 });
  const value = (name: string) =>
    sheet().querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value;

  const answerPage = (invitations = [invitation()]) => {
    http().expectOne({ method: 'GET', url: REGISTRATION_URL }).flush(registration());
    http().expectOne({ method: 'GET', url: INVITATIONS_URL }).flush(invitations);
  };

  async function open(language: 'de' | 'en' = 'en') {
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    const page = await openAdmin('/admin/registration', adminMe(language));
    const { root, refresh } = page;
    answerPage([]);
    await refresh();
    const label = language === 'en' ? 'Create invitation' : 'Einladung erstellen';
    const openSheet = async () => {
      button(root, label)!.focus();
      click(root, label);
      await refresh();
    };
    await openSheet();
    const send = async (note = '', email = '') => {
      if (note) typeInto(sheet(), 'note', note);
      if (email) typeInto(sheet(), 'email', email);
      await refresh();
      click(sheet(), 'Create link');
      await sendChange();
    };
    const create = async () => {
      await send();
      http().expectOne(CREATE).flush(CREATED);
      await refresh();
      answerPage();
      await refresh();
    };
    const close = async () => {
      sheet().querySelector<HTMLElement>('button[aria-label="Close"]')!.click();
      await refresh();
    };
    return { ...page, toast, openSheet, send, create, close };
  }

  it('asks for a note and an address, both optional', async () => {
    await open();
    expect(sheetTitle()).toBe('Create invitation');
    expect(textOf(fieldOf(sheet(), 'note'))).toContain('Note (optional)');
    expect(textOf(fieldOf(sheet(), 'email'))).toContain('Then only this address can use the link.');
    expect(sheet().querySelector('input[name="note"]')?.getAttribute('maxlength')).toBe('60');
    expect(textOf(sheet())).toContain('The person gets their own private household.');
    expectLabelsToWrap(sheet());
  });

  it('speaks German', async () => {
    await open('de');
    expect(sheetTitle()).toBe('Einladung erstellen');
    expect(textOf(sheet())).toContain('Notiz (freiwillig)');
    expect(textOf(sheet())).toContain('Dann kann nur diese Adresse den Link nutzen.');
    expect(button(sheet(), 'Link erstellen')).toBeDefined();
  });

  it.each([
    ['nothing', '', '', {}],
    ['only spaces', '  ', '  ', {}],
    ['a note', ' Lena ', '', { note: 'Lena' }],
    ['an address', '', ' lena@example.com ', { email: 'lena@example.com' }],
    ['both', 'Lena', 'lena@example.com', { note: 'Lena', email: 'lena@example.com' }],
  ])('sends what is filled in: %s', async (_, note, email, body) => {
    const { refresh, send } = await open();
    await send(note, email);
    const request = http().expectOne(CREATE);
    expect(request.request.body).toEqual(body);
    request.flush(CREATED);
    await refresh();
    answerPage();
  });

  it('shows the link and copies it, and the page has the new invitation', async () => {
    const { root, refresh, create, toast } = await open();
    await create();
    expect(sheetTitle()).toBe('Invitation link');
    expect(textOf(sheet())).toContain(LINK);
    expect(textOf(sheet())).toContain('Valid for 7 days and one user account.');
    await vi.waitFor(() => expect(focused()).toBe('Copy link'));
    click(sheet(), 'Copy link');
    await refresh();
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(toast).toHaveBeenCalledWith('Link copied', { tone: 'success' });
    click(sheet(), 'Done');
    await refresh();
    await isClosed();
    expect(textOf(root)).toContain('Tim (Fußball)');
    expect(focused()).toBe('Create invitation');
  });

  it('says that copying did not work, and still shows the link', async () => {
    const { refresh, create, toast } = await open();
    writeText.mockRejectedValue(new Error('not allowed'));
    await create();
    click(sheet(), 'Copy link');
    await refresh();
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('Copying didn’t work.'), {
      tone: 'warning',
    });
    expect(textOf(sheet())).toContain(LINK);
  });

  it('forgets the link when it closes, and keeps it nowhere', async () => {
    const { create, close, openSheet } = await open();
    await create();
    expect(await keptByBrowser()).not.toContain('abcdefghijklmnop');
    await close();
    await isClosed();
    expect(document.documentElement.outerHTML).not.toContain('abcdefghijklmnop');
    await openSheet();
    expect(sheetTitle()).toBe('Create invitation');
    expect(value('note')).toBe('');
  });

  it('does not show a link that comes after the sheet was closed', async () => {
    const { refresh, send, close, openSheet } = await open();
    await send('Lena');
    await close();
    await isClosed();
    await openSheet();
    http().expectOne(CREATE).flush(CREATED);
    await refresh();
    answerPage();
    await refresh();
    expect(sheetTitle()).toBe('Create invitation');
    expect(value('note')).toBe('');
    expect(document.documentElement.outerHTML).not.toContain('abcdefghijklmnop');
  });

  it('closes when the session ends', async () => {
    const { refresh, create } = await open();
    await create();
    TestBed.inject(SessionService).endLocally();
    await refresh();
    await isClosed();
    expect(document.documentElement.outerHTML).not.toContain('abcdefghijklmnop');
    http().match(() => true);
  });

  it('shows the errors at the fields', async () => {
    const { refresh, send } = await open();
    await send('Lena', 'lena');
    failWith(CREATE, 400, ErrorCode.VALIDATION_FAILED, {
      errors: { note: field('MAX_LENGTH', { max: 60 }), email: field('IS_EMAIL') },
    });
    await refresh();
    expect(fieldOf(sheet(), 'note').querySelector('[aria-invalid="true"]')).not.toBeNull();
    expect(fieldOf(sheet(), 'email').querySelector('[aria-invalid="true"]')).not.toBeNull();
    expect(textOf(sheet())).not.toContain('errors.');
    expect(sheet().querySelector('pn-banner')).toBeNull();
    expect(focused()).toBe('note');
    expect(value('email')).toBe('lena');
  });

  it('says how long to wait after too many invitations', async () => {
    const { refresh, send } = await open();
    await send('Lena');
    failWith(CREATE, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '120' } });
    await refresh();
    expect(textOf(sheet().querySelector('pn-banner'))).toContain('Try again in 2 minutes.');
    expect(value('note')).toBe('Lena');
  });

  it('says after a lost answer what to do, and reads the list again', async () => {
    const { root, refresh, send } = await open();
    await send('Lena');
    http().expectOne(CREATE).flush('?', { status: 500, statusText: 'Error' });
    await refresh();
    answerPage([invitation({ note: 'Lena' })]);
    await refresh();
    expect(textOf(sheet().querySelector('pn-banner'))).toContain(
      'There may already be an invitation, but its link can’t be shown any more.',
    );
    expect(textOf(root)).toContain('Lena');
    http().expectNone(CREATE);
  });

  it('sends nothing again by itself after a new sign-in', async () => {
    const { refresh, send } = await open();
    await send('Lena');
    failWith(CREATE, 401, ErrorCode.UNAUTHENTICATED);
    await signInAgain();
    await refresh();
    http().expectNone(CREATE);
    expect(textOf(sheet())).toContain('You’re signed in again, but nothing has been changed yet.');
    expect(value('note')).toBe('Lena');
  });

  describe('coming from B20', () => {
    async function arrive(registrationMode: RegistrationMode) {
      const page = await openAdmin('/admin', adminMe());
      http().expectOne('/api/me/mfa').flush(mfaStatus());
      http().expectOne(OVERVIEW_URL).flush(adminOverview());
      await page.refresh();
      const info = { createInvitation: true };
      await TestBed.inject(Router).navigateByUrl('/admin/registration', { info });
      await page.refresh();
      http().expectOne(REGISTRATION_URL).flush(registration({ registrationMode }));
      http().expectOne(INVITATIONS_URL).flush([]);
      await page.refresh();
      return page;
    }

    it('is open, and the address says nothing about it', async () => {
      const { refresh } = await arrive('invite');
      expect(sheetTitle()).toBe('Create invitation');
      expect(await keptByBrowser()).not.toContain('createInvitation');
      expect(TestBed.inject(Router).url).toBe('/admin/registration');
      sheet().querySelector<HTMLElement>('button[aria-label="Close"]')!.click();
      await refresh();
      await isClosed();
    });

    it('stays closed while sign-up is closed', async () => {
      await arrive('closed');
      expect(sheet()).toBeNull();
    });
  });

  it('goes with the page when the role is gone', async () => {
    const { root, refresh, send } = await open();
    await send();
    await refuseAdmin(CREATE, refresh);
    expect(textOf(root)).toContain('No access');
    await isClosed();
  });

  it('cannot be sent offline, and says why', async () => {
    const { refresh } = await open();
    TestBed.inject(Connectivity).lost();
    await refresh();
    const submit = button(sheet(), 'Create link');
    expect(submit?.disabled).toBe(true);
    const line = sheet().querySelector(`#${submit?.getAttribute('aria-describedby')}`);
    expect(textOf(line)).not.toBe('');
  });
});
