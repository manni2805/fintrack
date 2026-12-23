import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type MfaStatusResponse } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane';
import { loadPages } from '../../../testing/load-pages';
import { ENROLMENT, RECOVERY_CODES, mfaStatus } from '../../../testing/mfa';
import {
  answerCsrf,
  click,
  failWith,
  http,
  me,
  openSignedIn,
  problem,
  provideTestApp,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { FINTRACK_ICONS, provideFinTrackIcons } from '../../core/icons/fintrack-icons';

const OFF = mfaStatus({ enabled: false, enabledAt: null, recoveryCodesLeft: 0 });

describe('S15 two-factor sign-in', () => {
  loadPages(routes, '', 'more', 'profile');
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideTestApp({ routes }), provideFinTrackIcons()],
    }),
  );
  afterEach(() => {
    http().verify();
    vi.restoreAllMocks();
    document.body
      .querySelectorAll('pn-dialog-host, .pn-sheet')
      .forEach((element) => element.remove());
  });

  async function openProfile(status: MfaStatusResponse) {
    const page = await openSignedIn('/profile', [], me({}, 'en'), status);
    const row = () => page.root.querySelector<HTMLElement>('.ft-mfa-row')!;
    /** Opens the sheet; the page reads the state again then. */
    const openRow = async (now = status) => {
      row().querySelector<HTMLElement>('button')!.click();
      await page.refresh();
      http().expectOne('/api/me/mfa').flush(now);
      await page.refresh();
    };
    const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet')!;
    const title = () => textOf(sheet()?.querySelector('.pn-sheet-title'));
    return { ...page, row, openRow, sheet, title };
  }

  /** Turns it on in B29 up to the recovery codes. */
  async function openWithCodes() {
    const page = await openProfile(OFF);
    await page.openRow();
    typeInto(page.sheet(), 'currentPassword', 'my password 123');
    click(page.sheet(), 'Continue');
    await answerCsrf('old');
    http().expectOne('/api/me/mfa/enrolment').flush(ENROLMENT);
    await page.refresh();
    typeInto(page.sheet(), 'code', '123456');
    click(page.sheet(), 'Turn on');
    await settle();
    http().expectOne('/api/me/mfa/enrolment/confirm').flush({ recoveryCodes: RECOVERY_CODES });
    await page.refresh();
    return page;
  }

  it('wraps its name on a small phone instead of cutting it', async () => {
    const { row } = await openProfile(OFF);
    const name = row().querySelector('.ft-row-title-wrap');
    expect(textOf(name)).toBe('Two-factor sign-in');
  });

  it('off: the row says so and opens B29', async () => {
    const { root, row, openRow, title } = await openProfile(OFF);
    expect(textOf(row())).toContain('Two-factor sign-in');
    expect(textOf(row())).toContain('Off');
    // No codes are left while it is off, which is nothing to warn about.
    expect(root.querySelector('.ft-mfa-row pn-badge')).toBeNull();
    expect(row().querySelector('.pn-row-icon path')!.getAttribute('d')).toBe(
      FINTRACK_ICONS['shield'],
    );
    await openRow();
    expect(title()).toBe('Set up two-factor sign-in');
  });

  it('on: the row says so and opens B30', async () => {
    const { row, openRow, title } = await openProfile(mfaStatus());
    expect(textOf(row())).toContain('On');
    await openRow();
    expect(title()).toBe('Two-factor sign-in');
  });

  it('reads the state again when the row is opened: a code may be gone since (D02)', async () => {
    const { root, row, sheet, refresh } = await openProfile(mfaStatus());
    row().querySelector<HTMLElement>('button')!.click();
    await refresh();
    // The old state stays until the answer is here.
    expect(textOf(sheet())).toContain('10 recovery codes left');
    http()
      .expectOne('/api/me/mfa')
      .flush(mfaStatus({ recoveryCodesLeft: 9 }));
    await refresh();
    expect(textOf(sheet())).toContain('9 recovery codes left');
    expect(root.querySelector('.pn-banner-danger')).toBeNull();
  });

  it('keeps the old state when reading it on opening fails', async () => {
    const { root, row, sheet, refresh } = await openProfile(mfaStatus());
    row().querySelector<HTMLElement>('button')!.click();
    await refresh();
    http().expectOne('/api/me/mfa').error(new ProgressEvent('error'));
    await refresh();
    expect(textOf(sheet())).toContain('10 recovery codes left');
    expect(root.querySelector('.pn-banner-danger')).toBeNull();
  });

  it.each([
    ['turned off', mfaStatus(), OFF, 'Off', 'No second factor is set up.'],
    ['turned on', OFF, mfaStatus(), 'On', 'already set up'],
  ])(
    '%s in another tab: closes the sheet that does not fit any more and says why',
    async (_, known, now, state, text) => {
      const show = vi.spyOn(TestBed.inject(PnToast), 'show');
      const { row, openRow, sheet, refresh } = await openProfile(known);
      await openRow(now);
      await vi.waitFor(async () => {
        await refresh();
        expect(sheet()).toBeNull();
      });
      expect(textOf(row())).toContain(state);
      expect(show).toHaveBeenCalledWith(expect.stringContaining(text), { tone: 'danger' });
    },
  );

  it('an answer counts although a newer request fails', async () => {
    const { row, refresh } = await openProfile(mfaStatus());
    const open = () => row().querySelector<HTMLElement>('button')!.click();
    open();
    open();
    await refresh();
    const [older, newer] = http().match('/api/me/mfa');
    newer!.flush(problem(500, ErrorCode.INTERNAL_ERROR), { status: 500, statusText: 'Error' });
    await refresh();
    older!.flush(mfaStatus({ recoveryCodesLeft: 2 }));
    await refresh();
    expect(textOf(row().querySelector('pn-badge'))).toBe('Only 2 codes left');
  });

  it('a late answer does not replace a newer state', async () => {
    const { row, sheet, refresh } = await openProfile(OFF);
    row().querySelector<HTMLElement>('button')!.click();
    await refresh();
    const slow = http().expectOne('/api/me/mfa');
    typeInto(sheet(), 'currentPassword', 'my password 123');
    click(sheet(), 'Continue');
    await answerCsrf('old');
    http().expectOne('/api/me/mfa/enrolment').flush(ENROLMENT);
    await refresh();
    typeInto(sheet(), 'code', '123456');
    click(sheet(), 'Turn on');
    await settle();
    http().expectOne('/api/me/mfa/enrolment/confirm').flush({ recoveryCodes: RECOVERY_CODES });
    await refresh();
    http().expectOne('/api/me/mfa').flush(mfaStatus());
    http().expectOne('/api/me/sessions').flush([]);
    slow.flush(OFF);
    await refresh();
    expect(textOf(row())).toContain('On');
    // The codes are not saved yet, so nothing may close the sheet.
    expect(sheet().querySelectorAll('li')).toHaveLength(10);
  });

  it('an answer from before a change does not hide that reading the state failed', async () => {
    const { root, row, sheet, refresh } = await openProfile(OFF);
    row().querySelector<HTMLElement>('button')!.click();
    await refresh();
    const slow = http().expectOne('/api/me/mfa');
    typeInto(sheet(), 'currentPassword', 'my password 123');
    click(sheet(), 'Continue');
    await answerCsrf('old');
    http().expectOne('/api/me/mfa/enrolment').flush(ENROLMENT);
    await refresh();
    typeInto(sheet(), 'code', '123456');
    click(sheet(), 'Turn on');
    await settle();
    http().expectOne('/api/me/mfa/enrolment/confirm').flush({ recoveryCodes: RECOVERY_CODES });
    await refresh();
    failWith('/api/me/mfa', 500, ErrorCode.INTERNAL_ERROR);
    http().expectOne('/api/me/sessions').flush([]);
    slow.flush(OFF);
    await refresh();
    expect(root.querySelector('.pn-banner-danger')).not.toBeNull();
  });

  it('another user took over in another tab while the first code is checked: the start page opens', async () => {
    const page = await openProfile(OFF);
    await page.openRow();
    typeInto(page.sheet(), 'currentPassword', 'my password 123');
    click(page.sheet(), 'Continue');
    await answerCsrf('old');
    http().expectOne('/api/me/mfa/enrolment').flush(ENROLMENT);
    await page.refresh();
    typeInto(page.sheet(), 'code', '123456');
    click(page.sheet(), 'Turn on');
    await settle();
    failWith('/api/me/mfa/enrolment/confirm', 403, ErrorCode.CSRF_INVALID);
    await settle();
    http()
      .expectOne('/api/auth/me')
      .flush(me({ id: '33333333-3333-4333-8333-333333333333', email: 'other@example.com' }, 'en'));
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/'));
    expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it.each([
    [3, null],
    [2, 'Only 2 codes left'],
    [1, 'Only 1 code left'],
    [0, 'No codes left'],
  ])('%i recovery codes left: the row warns only from two on', async (recoveryCodesLeft, text) => {
    const { root, row } = await openProfile(mfaStatus({ recoveryCodesLeft }));
    const badge = row().querySelector('pn-badge');
    if (text === null) {
      expect(badge).toBeNull();
      return;
    }
    expect(textOf(badge)).toBe(text);
    expect(badge!.classList).toContain('pn-badge-warning');
    // The name of the button is its content, so a screen reader says the warning with the row.
    const name = textOf(row().querySelector('button'));
    expect(name).toContain('Two-factor sign-in');
    expect(name).toContain(text);
    // Said once: no banner below the list.
    expect(root.querySelector('.pn-banner-warning')).toBeNull();
  });

  it('reads state and sessions again once it is on: the other devices are signed out', async () => {
    const { row, refresh, sheet } = await openWithCodes();
    http().expectOne('/api/me/mfa').flush(mfaStatus());
    http().expectOne('/api/me/sessions').flush([]);
    await refresh();
    expect(textOf(row())).toContain('On');
    expect(sheet().querySelectorAll('li')).toHaveLength(10);
  });

  it('leaving the page asks while the recovery codes are not saved', async () => {
    const { refresh, sheet } = await openWithCodes();
    http().expectOne('/api/me/mfa').flush(mfaStatus());
    http().expectOne('/api/me/sessions').flush([]);
    await refresh();
    const router = TestBed.inject(Router);
    const dialog = () =>
      [...document.body.querySelectorAll<HTMLElement>('[role="alertdialog"]')].at(-1)!;

    const first = router.navigateByUrl('/more');
    await settle();
    await vi.waitFor(() => expect(textOf(dialog())).toContain('Close without saving the codes?'));
    click(dialog(), 'Back to the codes');
    await expect(first).resolves.toBe(false);
    expect(sheet().querySelectorAll('li')).toHaveLength(10);

    const second = router.navigateByUrl('/more');
    await settle();
    await vi.waitFor(() => expect(textOf(dialog())).toContain('Close without saving the codes?'));
    click(dialog(), 'Close anyway');
    await expect(second).resolves.toBe(true);
    expect(router.url).toBe('/more');
  });

  it('asks only about the codes when the name is not saved either', async () => {
    const { root, refresh } = await openWithCodes();
    http().expectOne('/api/me/mfa').flush(mfaStatus());
    http().expectOne('/api/me/sessions').flush([]);
    typeInto(root, 'name', 'New Name');
    await refresh();
    const router = TestBed.inject(Router);
    const dialogs = () => [
      ...document.body.querySelectorAll<HTMLElement>('.pn-layer:not([inert]) [role="alertdialog"]'),
    ];
    const leaving = router.navigateByUrl('/more');
    await vi.waitFor(() => expect(dialogs()).toHaveLength(1));
    click(dialogs()[0]!, 'Close anyway');
    await expect(leaving).resolves.toBe(true);
    expect(router.url).toBe('/more');
    await vi.waitFor(() => expect(dialogs()).toHaveLength(0));
  });

  it('leaving the page while the first code is checked waits for the answer', async () => {
    const page = await openProfile(OFF);
    await page.openRow();
    typeInto(page.sheet(), 'currentPassword', 'my password 123');
    click(page.sheet(), 'Continue');
    await answerCsrf('old');
    http().expectOne('/api/me/mfa/enrolment').flush(ENROLMENT);
    await page.refresh();
    typeInto(page.sheet(), 'code', '123456');
    click(page.sheet(), 'Turn on');
    await settle();
    const confirm = http().expectOne('/api/me/mfa/enrolment/confirm');
    const leaving = TestBed.inject(Router).navigateByUrl('/more');
    await settle();
    expect(TestBed.inject(Router).url).toBe('/profile');
    confirm.flush({ recoveryCodes: RECOVERY_CODES });
    await settle();
    http().expectOne('/api/me/mfa').flush(mfaStatus());
    http().expectOne('/api/me/sessions').flush([]);
    const dialog = () =>
      [...document.body.querySelectorAll<HTMLElement>('[role="alertdialog"]')].at(-1)!;
    await vi.waitFor(() => expect(textOf(dialog())).toContain('Close without saving the codes?'));
    click(dialog(), 'Back to the codes');
    await expect(leaving).resolves.toBe(false);
    await page.refresh();
    expect(page.sheet().querySelectorAll('li')).toHaveLength(10);
  });

  it('a state that cannot be read shows the error with "Try again"', async () => {
    const harness = await openSignedIn('/profile');
    http().expectOne('/api/me/sessions').flush([]);
    failWith('/api/me/mfa', 500, ErrorCode.INTERNAL_ERROR);
    await harness.refresh();
    const banner = harness.root.querySelector<HTMLElement>('.pn-banner-danger')!;
    expect(banner).not.toBeNull();
    banner.querySelector<HTMLButtonElement>('button')!.click();
    await settle();
    http().expectOne('/api/me/mfa').flush(mfaStatus());
    await harness.refresh();
    expect(textOf(harness.root.querySelector('.ft-mfa-row'))).toContain('On');
  });
});
