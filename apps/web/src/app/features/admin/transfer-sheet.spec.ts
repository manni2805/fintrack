import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type AdminUserSummary, ErrorCode } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import {
  MIA_ID,
  OVERVIEW_URL,
  TRANSFER_URL,
  USERS_URL,
  adminMe,
  adminOverview,
  openAdmin,
  refuseAdmin,
  sendChange,
  signInAgain,
  userSummary,
} from '../../../testing/admin';
import { loadPages } from '../../../testing/load-pages';
import { withoutLoadingStates } from '../../../testing/loading-states';
import { expectLabelsToWrap, keptByBrowser, mfaStatus } from '../../../testing/mfa';
import {
  LEVEL_1,
  answerCsrf,
  button,
  click,
  failWith,
  field,
  fieldOf,
  focused,
  http,
  me,
  provideTestApp,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/auth/session.service';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { Connectivity } from '../../core/network/connectivity';

const MFA = '/api/me/mfa';
const ME = '/api/auth/me';
const PASSWORD = 'my password 123';
const RECOVERY_CODE = 'ABCD-EFGH-JKMN-PQRS';
const MFA_OFF = mfaStatus({ enabled: false, enabledAt: null, recoveryCodesLeft: 0 });
const NO_CONTENT = { status: 204, statusText: 'No Content' };
const QUESTION = 'Who should become the administrator?';

const OTHER = { id: '99999999-9999-4999-8999-999999999999', email: 'other@example.com' };
const SELF = userSummary({
  ...adminMe().user,
  mfaEnabled: true,
});
const MIA = userSummary({ mfaEnabled: true });
const BEN = userSummary({ id: 'ben', name: 'Ben Adler', email: 'ben@example.com' });
const ADA = userSummary({
  id: 'ada',
  name: 'Ada Berg',
  email: 'ada@example.com',
  mfaEnabled: true,
  deactivated: true,
});
const LEO = userSummary({
  id: 'leo',
  name: 'Leo Fuchs',
  email: 'leo@example.com',
  mfaEnabled: true,
});

describe('B38 transfer administrator role', () => {
  loadPages(routes, '', 'admin', 'more');
  withoutLoadingStates();
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideTestApp({ routes }), provideFinTrackIcons()],
    }),
  );
  afterEach(() => {
    http().verify();
    vi.restoreAllMocks();
    document.body.querySelectorAll('pn-dialog-host, .pn-sheet').forEach((e) => e.remove());
  });

  const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet')!;
  /** The newest: one that is answered is still leaving. */
  const dialog = () => [...document.body.querySelectorAll<HTMLElement>('.pn-dialog')].at(-1)!;
  const isClosed = () => vi.waitFor(() => expect(sheet()).toBeNull(), { timeout: 2000 });
  const input = (name: string) => sheet().querySelector<HTMLInputElement>(`input[name="${name}"]`);
  const rows = () => [...sheet().querySelectorAll<HTMLElement>('pn-list-row')];
  const choose = (name: string) =>
    rows()
      .find((row) => textOf(row.querySelector('.pn-row-title')) === name)!
      .querySelector('button')!
      .click();
  const banner = () => textOf(sheet().querySelector('.pn-banner-danger'));
  const close = () => sheet().querySelector<HTMLElement>('button[aria-label="Close"]')!.click();

  /** Opens S30 and there the sheet, on its first step. */
  async function open({ mfa = mfaStatus(), language = 'en' as 'de' | 'en' } = {}) {
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    const page = await openAdmin('/admin', adminMe(language));
    const { root, refresh } = page;
    http().expectOne(MFA).flush(mfa);
    http().expectOne(OVERVIEW_URL).flush(adminOverview());
    await refresh();
    const row = () =>
      [...root.querySelectorAll<HTMLButtonElement>('.ft-page button.pn-row')].find((each) =>
        /Transfer administrator role|Administrator übertragen/.test(textOf(each)),
      )!;
    const openSheet = async () => {
      row().focus();
      row().click();
      await refresh();
    };
    await openSheet();
    const title = () => root.querySelector(`ft-page-header :is(${LEVEL_1})`);
    return { ...page, toast, row, openSheet, title };
  }

  /** Step 2 with these people. */
  async function openPeople(users: AdminUserSummary[], language: 'de' | 'en' = 'en') {
    const page = await open({ language });
    http().expectOne(USERS_URL).flush(users);
    await page.refresh();
    return page;
  }

  /** Step 3 for Mia. */
  async function openProof(language: 'de' | 'en' = 'en') {
    const page = await openPeople([SELF, MIA, BEN], language);
    choose('Mia Kraus');
    await page.refresh();
    /** Fills in what is asked for, and answers the question with “Transfer”. */
    const send = async (code = '123456') => {
      typeInto(sheet(), 'currentPassword', PASSWORD);
      typeInto(sheet(), 'code', code);
      await page.refresh();
      click(sheet(), 'Transfer');
      await page.refresh();
      click(dialog(), 'Transfer');
      await sendChange();
    };
    const lose = async () => {
      await send();
      http().expectOne(TRANSFER_URL).error(new ProgressEvent('error'));
      await page.refresh();
    };
    return { ...page, send, lose };
  }

  /** The start page is there, and nothing of the administration was asked again. */
  async function expectTransferred(page: Awaited<ReturnType<typeof open>>) {
    await page.refresh();
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/'));
    await page.refresh();
    expect(page.toast).toHaveBeenCalledExactlyOnceWith('Administrator changed', {
      tone: 'success',
    });
    await isClosed();
    await vi.waitFor(() => expect(document.activeElement).toBe(page.title()));
    expect(textOf(page.title())).toBe('Overview');
    expect(TestBed.inject(SessionService).user()?.isInstanceAdmin).toBe(false);
    expect(textOf(page.root.querySelector('.pn-sidebar'))).not.toContain('Administration');
    http().expectNone((request) => request.url.startsWith('/api/admin'));
  }

  /** Somebody else is here now: they start on the start page, as after D02. */
  async function expectTakenOver(refresh: () => Promise<void>) {
    await refresh();
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/'));
    await isClosed();
    expect(TestBed.inject(SessionService).user()?.id).toBe(OTHER.id);
    http().expectNone(TRANSFER_URL);
  }

  describe('without a second factor', () => {
    it('asks to set it up first, and opens that (B29)', async () => {
      const { refresh, root } = await open({ mfa: MFA_OFF });
      expect(textOf(sheet().querySelector('.pn-sheet-title'))).toBe('Transfer administrator role');
      expect(textOf(sheet().querySelector('.pn-banner-warning'))).toBe(
        'Set up two-factor sign-in firstThe role can only be transferred with password and code.',
      );
      const setUp = button(sheet(), 'Set up now')!;
      expect(setUp.classList).toContain('pn-btn-filled');
      await vi.waitFor(() => expect(document.activeElement).toBe(setUp));
      http().expectNone(USERS_URL);
      setUp.click();
      await refresh();
      await vi.waitFor(async () => {
        await refresh();
        expect(document.body.querySelectorAll('.pn-sheet')).toHaveLength(1);
      });
      expect(textOf(sheet())).toContain('Set up two-factor sign-in');
      expect(input('currentPassword')).not.toBeNull();
      await vi.waitFor(() => expect(focused()).toBe('currentPassword'));
      close();
      await refresh();
      await isClosed();
      expect(root.contains(document.activeElement)).toBe(true);
    });

    it('comes back to this step when the factor was turned off meanwhile', async () => {
      const { refresh, send } = await openProof();
      await send();
      failWith(TRANSFER_URL, 409, ErrorCode.MFA_NOT_ENABLED);
      await refresh();
      http().expectOne(MFA).flush(MFA_OFF);
      http().expectOne(OVERVIEW_URL).flush(adminOverview());
      await refresh();
      expect(textOf(sheet())).toContain('Set up two-factor sign-in first');
      expect(input('currentPassword')).toBeNull();
      await vi.waitFor(() => expect(focused()).toBe('Set up now'));
    });
  });

  describe('the person', () => {
    it('is one of all others: those that can be chosen first, each by name', async () => {
      const { root } = await openPeople([SELF, BEN, MIA, ADA, LEO]);
      expect(textOf(sheet().querySelector('h3'))).toBe(QUESTION);
      expect(rows().map((row) => textOf(row.querySelector('.pn-row-title')))).toEqual([
        'Leo Fuchs',
        'Mia Kraus',
        'Ada Berg',
        'Ben Adler',
      ]);
      expect(rows().map((row) => textOf(row.querySelector('.pn-row-sub')))).toEqual([
        'leo@example.com',
        'mia@example.com',
        'Deactivated',
        'No two-factor sign-in',
      ]);
      expect(textOf(sheet().querySelector('.pn-list-foot'))).toBe(
        'You can only choose active people with two-factor sign-in.',
      );
      expect(textOf(root)).not.toContain('ada@example.com');
    });

    it('cannot be somebody unsuitable: said, and only avatar and name are muted', async () => {
      await openPeople([SELF, BEN, ADA]);
      expect(rows()).toHaveLength(2);
      for (const row of rows()) {
        expect(row.getAttribute('aria-disabled')).toBe('true');
        expect(row.querySelector('button')).toBeNull();
        expect(row.querySelectorAll('.ft-unavailable')).toHaveLength(2);
        expect(row.querySelector('.pn-row-sub .ft-unavailable')).toBeNull();
      }
      expect(textOf(sheet())).toContain('You can only choose active people');
    });

    it('is missing while there is nobody else', async () => {
      await openPeople([SELF]);
      expect(textOf(sheet().querySelector('pn-empty-state'))).toBe(
        'Nobody here yet Invite a second person first. They need two-factor sign-in.',
      );
      expect(rows()).toHaveLength(0);
    });

    it('has the question focused first, and then the password', async () => {
      const { refresh } = await openPeople([SELF, MIA]);
      await vi.waitFor(() => expect(textOf(document.activeElement)).toBe(QUESTION));
      choose('Mia Kraus');
      await refresh();
      await vi.waitFor(() => expect(focused()).toBe('currentPassword'));
    });

    it('says what went wrong, and tries again', async () => {
      const { refresh } = await open();
      failWith(USERS_URL, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      button(sheet(), 'Retry')!.focus();
      click(sheet(), 'Retry');
      await refresh();
      http().expectOne(USERS_URL).flush([SELF, MIA]);
      await refresh();
      expect(rows()).toHaveLength(1);
      await vi.waitFor(() => expect(textOf(document.activeElement)).toBe(QUESTION));
    });

    it('is not known offline', async () => {
      const { refresh } = await open();
      http().expectOne(USERS_URL).error(new ProgressEvent('error'));
      await refresh();
      expect(textOf(sheet())).toContain('Not available offline');
      click(sheet(), 'Back');
      await refresh();
      await isClosed();
    });

    it('speaks German', async () => {
      await openPeople([SELF, BEN], 'de');
      expect(textOf(sheet().querySelector('.pn-sheet-title'))).toBe('Administrator übertragen');
      expect(textOf(sheet())).toContain('Wer soll Administrator werden?');
      expect(textOf(sheet())).toContain('Ohne Zwei-Faktor-Anmeldung');
    });
  });

  describe('the proof', () => {
    it('says who gets the role and what that means', async () => {
      await openProof();
      expect(textOf(sheet().querySelector('.pn-sheet-title'))).toBe('Transfer administrator role');
      expect(rows()).toHaveLength(1);
      expect(textOf(rows()[0])).toContain('Mia Kraus');
      expect(textOf(rows()[0])).toContain('mia@example.com');
      expect(textOf(sheet())).toContain(
        'Confirm with your password and a code. Mia Kraus becomes administrator immediately and you lose the role.',
      );
      const actions = [...sheet().querySelectorAll('.pn-sheet-actions button')];
      expect(actions.map(textOf)).toEqual(['Transfer', 'Choose another person']);
      expect(actions[0]?.classList).toContain('pn-btn-destructive');
      expect(actions[1]?.classList).toContain('pn-btn-plain');
      expectLabelsToWrap(sheet().querySelector('.pn-sheet-actions')!);
    });

    it('speaks German', async () => {
      await openProof('de');
      expect(textOf(sheet())).toContain(
        'Bestätige mit deinem Passwort und einem Code. Mia Kraus wird sofort Administrator, du verlierst die Rolle.',
      );
      expect(button(sheet(), 'Andere Person wählen')).toBeDefined();
    });

    it('is dropped on the way back to the people', async () => {
      const { refresh } = await openProof();
      typeInto(sheet(), 'currentPassword', PASSWORD);
      typeInto(sheet(), 'code', '123456');
      click(sheet(), 'Choose another person');
      await refresh();
      http().expectOne(USERS_URL).flush([SELF, MIA, LEO]);
      await refresh();
      await vi.waitFor(() => expect(textOf(document.activeElement)).toBe(QUESTION));
      choose('Leo Fuchs');
      await refresh();
      expect(textOf(sheet())).toContain('Leo Fuchs becomes administrator immediately');
      expect(input('currentPassword')?.value).toBe('');
      expect(input('code')?.value).toBe('');
    });

    it('reports empty fields before it asks', async () => {
      const { refresh } = await openProof();
      click(sheet(), 'Transfer');
      await refresh();
      expect(textOf(fieldOf(sheet(), 'currentPassword'))).toContain('Fill in this field.');
      expect(textOf(sheet())).toContain('Enter the code.');
      expect(focused()).toBe('currentPassword');
      expect(dialog()).toBeUndefined();
    });

    it('asks before it sends, and “Cancel” keeps what was typed', async () => {
      const { refresh } = await openProof();
      typeInto(sheet(), 'currentPassword', PASSWORD);
      typeInto(sheet(), 'code', '123456');
      await refresh();
      click(sheet(), 'Transfer');
      await refresh();
      expect(textOf(dialog())).toContain('Transfer administrator role?');
      expect(textOf(dialog())).toContain('Only Mia Kraus can give the role back to you.');
      expect(button(dialog(), 'Transfer')?.className).toContain('destructive');
      click(dialog(), 'Cancel');
      await refresh();
      http().expectNone(TRANSFER_URL);
      expect(input('currentPassword')?.value).toBe(PASSWORD);
      expect(input('code')?.value).toBe('123456');
      await vi.waitFor(() => expect(focused()).toBe('currentPassword'));
    });

    it('sends nothing when the connection went while it asked', async () => {
      const { refresh } = await openProof();
      typeInto(sheet(), 'currentPassword', PASSWORD);
      typeInto(sheet(), 'code', '123456');
      await refresh();
      click(sheet(), 'Transfer');
      await refresh();
      TestBed.inject(Connectivity).lost();
      click(dialog(), 'Transfer');
      await refresh();
      http().expectNone(TRANSFER_URL);
      expect(input('code')?.value).toBe('123456');
    });

    it('is disabled offline, with the usual line', async () => {
      const { refresh } = await openProof();
      TestBed.inject(Connectivity).lost();
      await refresh();
      const submit = button(sheet(), 'Transfer')!;
      expect(submit.disabled).toBe(true);
      expect(textOf(document.getElementById(submit.getAttribute('aria-describedby')!))).toContain(
        'You can make changes again once you are online.',
      );
    });
  });

  describe('success', () => {
    it.each([
      ['a code of the app', '123456'],
      ['a recovery code', RECOVERY_CODE],
    ])('with %s: new session, start page, toast', async (_, code) => {
      const page = await openProof();
      if (code === RECOVERY_CODE) {
        click(sheet(), 'Use a recovery code');
        await page.refresh();
      }
      await page.send(code);
      const request = http().expectOne({ method: 'POST', url: TRANSFER_URL });
      expect(request.request.body).toEqual({ userId: MIA_ID, currentPassword: PASSWORD, code });
      request.flush(null, NO_CONTENT);
      await answerCsrf('new');
      http().expectOne(ME).flush(me({}, 'en'));
      await expectTransferred(page);
      expect(await keptByBrowser()).not.toContain(PASSWORD);
    });

    it('stands even if the session cannot be read again', async () => {
      const page = await openProof();
      await page.send();
      http().expectOne(TRANSFER_URL).flush(null, NO_CONTENT);
      await answerCsrf('new');
      failWith(ME, 500, ErrorCode.INTERNAL_ERROR);
      await expectTransferred(page);
    });

    it('is not said to somebody else who has signed in in another tab', async () => {
      const { refresh, send, toast } = await openProof();
      await send();
      http().expectOne(TRANSFER_URL).flush(null, NO_CONTENT);
      await answerCsrf('new');
      http().expectOne(ME).flush(me(OTHER, 'en'));
      await expectTakenOver(refresh);
      expect(toast).not.toHaveBeenCalled();
    });

    it('is said also if the sheet was closed meanwhile', async () => {
      const page = await openProof();
      await page.send();
      close();
      await page.refresh();
      http().expectOne(TRANSFER_URL).flush(null, NO_CONTENT);
      await answerCsrf('new');
      http().expectOne(ME).flush(me({}, 'en'));
      await expectTransferred(page);
    });

    it('leaves somebody who has gone to another page there', async () => {
      const { root, refresh, send, toast } = await openProof();
      await send();
      close();
      await refresh();
      await TestBed.inject(Router).navigateByUrl('/more');
      await refresh();
      http().expectOne(TRANSFER_URL).flush(null, NO_CONTENT);
      await answerCsrf('new');
      http().expectOne(ME).flush(me({}, 'en'));
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/more');
      expect(toast).toHaveBeenCalledWith('Administrator changed', { tone: 'success' });
      expect(textOf(root.querySelector('.ft-page'))).not.toContain('Administration');
    });
  });

  describe('refused', () => {
    it.each([
      ['currentPassword', 'CURRENT_PASSWORD_INCORRECT', 'password is incorrect'],
      ['code', 'MFA_CODE_INVALID', 'code'],
    ])('shows a wrong %s at its field', async (name, code, text) => {
      const { refresh, send, toast } = await openProof();
      await send();
      failWith(TRANSFER_URL, 400, ErrorCode.VALIDATION_FAILED, { errors: { [name]: field(code) } });
      await refresh();
      const wrong = input(name)!;
      expect(wrong.getAttribute('aria-invalid')).toBe('true');
      expect(textOf(wrong.closest('pn-text-field, pn-code-field')).toLowerCase()).toContain(text);
      expect(focused()).toBe(name);
      expect(toast).not.toHaveBeenCalled();
    });

    it('says how long to wait, and that a recovery code may still work', async () => {
      const { refresh, send } = await openProof();
      await send();
      failWith(TRANSFER_URL, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '120' } });
      await refresh();
      const limited = textOf(sheet().querySelector('.pn-banner-warning'));
      expect(limited).toContain('Too many attempts');
      expect(limited).toContain('2 minutes');
      expect(limited).toContain('A recovery code may still work.');
    });

    it.each([
      ['TRANSFER_TARGET_INVALID', () => failWith(TRANSFER_URL, 409, 'TRANSFER_TARGET_INVALID')],
      [
        'a field error of userId',
        () =>
          failWith(TRANSFER_URL, 400, ErrorCode.VALIDATION_FAILED, {
            errors: { userId: field('IS_UUID') },
          }),
      ],
    ])('goes back to the people on %s, and reads them again', async (_, refuse) => {
      const { refresh, send } = await openProof();
      await send();
      refuse();
      await refresh();
      http()
        .expectOne(USERS_URL)
        .flush([SELF, LEO, { ...MIA, deactivated: true }]);
      await refresh();
      expect(banner()).toBe('This person can’t become the administrator. Choose somebody else.');
      expect(input('currentPassword')).toBeNull();
      const question = sheet().querySelector('h3')!;
      await vi.waitFor(() => expect(document.activeElement).toBe(question));
      expect(textOf(document.getElementById(question.getAttribute('aria-describedby')!))).toContain(
        'This person can’t become the administrator.',
      );
      choose('Leo Fuchs');
      await refresh();
      expect(input('currentPassword')?.value).toBe('');
      expect(banner()).toBe('');
    });

    it('closes with “No access” when the role is gone already', async () => {
      const { root, refresh, send, toast, title } = await openProof();
      await send();
      await refuseAdmin(TRANSFER_URL, refresh);
      await isClosed();
      expect(textOf(root)).toContain('No access');
      expect(toast).not.toHaveBeenCalled();
      expect(TestBed.inject(Router).url).toBe('/admin');
      await vi.waitFor(() => expect(document.activeElement).toBe(title()));
    });
  });

  describe('refused after the sheet was closed', () => {
    /** Sends the transfer to Mia and closes the sheet while it is on its way. */
    async function leave() {
      const page = await openProof();
      await page.send();
      close();
      await page.refresh();
      await isClosed();
      return page;
    }

    /** As `leave()`, and then chooses Leo. */
    async function leaveForLeo() {
      const page = await leave();
      await page.openSheet();
      http().expectOne(USERS_URL).flush([SELF, MIA, LEO]);
      await page.refresh();
      choose('Leo Fuchs');
      await page.refresh();
      typeInto(sheet(), 'currentPassword', PASSWORD);
      return page;
    }

    const expectStillLeo = () => {
      expect(textOf(sheet())).toContain('Leo Fuchs becomes administrator immediately');
      expect(input('currentPassword')?.value).toBe(PASSWORD);
      expect(banner()).toBe('');
    };

    it('says why it failed', async () => {
      const { refresh, toast } = await leave();
      failWith(TRANSFER_URL, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(toast).toHaveBeenCalledExactlyOnceWith('Not saved: Something went wrong. Try again.', {
        tone: 'danger',
      });
    });

    it('names what was wrong at a field', async () => {
      const { refresh, toast } = await leave();
      failWith(TRANSFER_URL, 400, ErrorCode.VALIDATION_FAILED, {
        errors: { currentPassword: field('CURRENT_PASSWORD_INCORRECT') },
      });
      await refresh();
      expect(toast).toHaveBeenCalledExactlyOnceWith(
        'Not saved: The current password is incorrect.',
        { tone: 'danger' },
      );
    });

    it('says what is known after a lost answer', async () => {
      const { refresh, toast } = await leave();
      http().expectOne(TRANSFER_URL).error(new ProgressEvent('error'));
      await refresh();
      http().expectOne(ME).flush(adminMe());
      await refresh();
      expect(toast).toHaveBeenCalledExactlyOnceWith(
        'No answer from FinTrack. The role isn’t transferred yet. Try again.',
        { tone: 'danger' },
      );
    });

    it('says it also when the page has been left', async () => {
      const { refresh, toast } = await leave();
      await TestBed.inject(Router).navigateByUrl('/more');
      await refresh();
      failWith(TRANSFER_URL, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(toast).toHaveBeenCalledTimes(1);
    });

    it('stays at the person chosen meanwhile if the first one cannot get the role', async () => {
      const { refresh, toast } = await leaveForLeo();
      failWith(TRANSFER_URL, 409, ErrorCode.TRANSFER_TARGET_INVALID);
      await refresh();
      expectStillLeo();
      expect(toast).toHaveBeenCalledExactlyOnceWith(
        'Mia Kraus: This person can’t become the administrator. Choose somebody else.',
        { tone: 'danger' },
      );
    });

    it('stays there also if the second factor is off, and the page reads it again', async () => {
      const { refresh, toast } = await leaveForLeo();
      failWith(TRANSFER_URL, 409, ErrorCode.MFA_NOT_ENABLED);
      await refresh();
      http().expectOne(MFA).flush(MFA_OFF);
      http().expectOne(OVERVIEW_URL).flush(adminOverview());
      await refresh();
      expectStillLeo();
      expect(toast).toHaveBeenCalledExactlyOnceWith('Not saved: No second factor is set up.', {
        tone: 'danger',
      });
    });
  });

  describe('D02 while sending', () => {
    it('waits for a new decision', async () => {
      const { refresh, send, toast } = await openProof();
      await send();
      failWith(TRANSFER_URL, 401, ErrorCode.UNAUTHENTICATED);
      await signInAgain();
      await refresh();
      http().expectNone(TRANSFER_URL);
      expect(banner()).toBe('You’re signed in again, but the role isn’t transferred yet.');
      expect(input('currentPassword')?.value).toBe(PASSWORD);
      expect(input('code')?.value).toBe('');
      expect(focused()).toBe('code');
      expect(toast).not.toHaveBeenCalled();
    });

    it('shows “No access” if the role is gone after it', async () => {
      const { root, refresh, send } = await openProof();
      await send();
      failWith(TRANSFER_URL, 401, ErrorCode.UNAUTHENTICATED);
      await signInAgain(me({}, 'en'));
      await refresh();
      await isClosed();
      expect(textOf(root)).toContain('No access');
      http().expectNone(TRANSFER_URL);
    });
  });

  describe('after a lost answer', () => {
    it('has worked if the role is gone', async () => {
      const page = await openProof();
      await page.lose();
      http().expectOne(ME).flush(me({}, 'en'));
      await answerCsrf('new');
      await expectTransferred(page);
    });

    it('has worked also if the new session never arrived, after signing in again', async () => {
      const page = await openProof();
      await page.lose();
      failWith(ME, 401, ErrorCode.UNAUTHENTICATED);
      await signInAgain(me({}, 'en'));
      http().expectOne(ME).flush(me({}, 'en'));
      await answerCsrf('new');
      await expectTransferred(page);
    });

    it.each([
      ['somebody', me(OTHER, 'en')],
      ['the new administrator', me({ ...OTHER, isInstanceAdmin: true }, 'en')],
    ])('says nothing to %s who has signed in in another tab', async (_, other) => {
      const { refresh, lose, toast } = await openProof();
      await lose();
      http().expectOne(ME).flush(other);
      await expectTakenOver(refresh);
      expect(toast).not.toHaveBeenCalled();
    });

    it('is not transferred yet if the role is still there, and is not sent again', async () => {
      const { refresh, lose, toast } = await openProof();
      await lose();
      http().expectOne(ME).flush(adminMe());
      await refresh();
      expect(banner()).toBe('No answer from FinTrack. The role isn’t transferred yet. Try again.');
      expect(input('currentPassword')?.value).toBe(PASSWORD);
      expect(input('code')?.value).toBe('');
      http().expectNone(TRANSFER_URL);
      expect(toast).not.toHaveBeenCalled();
    });

    it('says that it may have worked without another answer', async () => {
      const { refresh, lose } = await openProof();
      await lose();
      http().expectOne(ME).error(new ProgressEvent('error'));
      await refresh();
      expect(banner()).toBe(
        'No answer from FinTrack. The role may already be transferred. Check your connection and try again.',
      );
      http().expectNone(TRANSFER_URL);
    });

    it('looks first whether it has worked before the next try is sent', async () => {
      const page = await openProof();
      await page.lose();
      http().expectOne(ME).flush(adminMe());
      await page.refresh();
      // The first one arrived late.
      await page.send('654321');
      http().expectNone(TRANSFER_URL);
      http().expectOne(ME).flush(me({}, 'en'));
      await answerCsrf('new');
      await expectTransferred(page);
    });

    it('sends the next try if it has not worked', async () => {
      const page = await openProof();
      await page.lose();
      http().expectOne(ME).flush(adminMe());
      await page.refresh();
      await page.send('654321');
      http().expectOne(ME).flush(adminMe());
      await sendChange();
      const request = http().expectOne(TRANSFER_URL);
      expect(request.request.body).toMatchObject({ code: '654321' });
      request.flush(null, NO_CONTENT);
      await answerCsrf('new');
      http().expectOne(ME).flush(me({}, 'en'));
      await expectTransferred(page);
    });
  });

  describe('closing', () => {
    it.each([
      ['the set-up', () => open({ mfa: MFA_OFF })],
      ['the people', () => openPeople([SELF, MIA])],
      ['the proof', () => openProof()],
    ])('at %s changes nothing, and the row has the focus again', async (_, openStep) => {
      const { refresh, row } = await openStep();
      close();
      await refresh();
      await isClosed();
      expect(document.activeElement).toBe(row());
      http().expectNone(TRANSFER_URL);
    });

    it('starts anew the next time', async () => {
      const { refresh, openSheet } = await openProof();
      typeInto(sheet(), 'currentPassword', PASSWORD);
      close();
      await refresh();
      await isClosed();
      await openSheet();
      http().expectOne(USERS_URL).flush([SELF, MIA]);
      await refresh();
      expect(textOf(sheet())).toContain(QUESTION);
      choose('Mia Kraus');
      await refresh();
      expect(input('currentPassword')?.value).toBe('');
    });

    it('happens by itself when the role goes to somebody else', async () => {
      const { root, refresh, title } = await openProof();
      TestBed.inject(SessionService).updateUser(me().user);
      await refresh();
      await isClosed();
      expect(textOf(root)).toContain('No access');
      await vi.waitFor(() => expect(document.activeElement).toBe(title()));
    });

    it('happens with the session (E5)', async () => {
      await openProof();
      typeInto(sheet(), 'currentPassword', PASSWORD);
      TestBed.inject(SessionService).endLocally();
      await isClosed();
      await settle();
      http().match(() => true);
    });
  });
});
