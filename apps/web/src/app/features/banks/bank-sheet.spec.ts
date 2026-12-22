import { TestBed } from '@angular/core/testing';
import {
  BANK_LOGO_MAX_MEGABYTES,
  type BankKey,
  ErrorCode,
  type MeResponse,
} from '@fintrack/shared';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnToast } from '@manni2805/pane/toast';
import { bankInfo, bankList, banksUrl, imageFile, logoUrl } from '../../../testing/banks';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerRefresh,
  answerSwitch,
  openSheet,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  answerCsrf,
  blur,
  button,
  click,
  failWith,
  focused,
  http,
  me,
  problem,
  provideTestApp,
  settle,
  startSession,
  textOf,
} from '../../../testing/test-app';
import { ReloginService } from '../../core/auth/relogin.service';
import { SessionService } from '../../core/auth/session.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { BankSheet } from './bank-sheet';

const PUT = { method: 'PUT', url: logoUrl('ing') };
const DELETE = { method: 'DELETE', url: logoUrl('ing') };
const HOUSEHOLDS = [privateSummary(), sharedSummary()];
const user = (active = PRIVATE_ID): MeResponse => withHouseholds(me({}, 'en'), HOUSEHOLDS, active);

describe('B27 bank logo', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({ providers: provideTestApp({ banks: 'backend' }) }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  async function open(logos: Partial<Record<BankKey, string>> = {}) {
    await startSession({}, user());
    const opened = await openSheet(BankSheet, { householdId: PRIVATE_ID, bankKey: 'ing' });
    http().expectOne(banksUrl()).flush(bankList(logos));
    await opened.refresh();
    return opened;
  }
  const toast = () => vi.spyOn(TestBed.inject(PnToast), 'show');
  const input = (sheet: HTMLElement) => {
    const found = sheet.querySelector<HTMLInputElement>('input[type="file"]');
    if (!found) throw new Error('no file input');
    return found;
  };
  /** What the picker of the device does once a file is chosen. */
  const pick = (sheet: HTMLElement, file = imageFile()) => {
    Object.defineProperty(input(sheet), 'files', { value: [file], configurable: true });
    input(sheet).dispatchEvent(new Event('change'));
  };
  const picture = (sheet: HTMLElement) =>
    sheet.querySelector('pn-avatar img')?.getAttribute('src') ?? null;
  const banner = (sheet: HTMLElement) => textOf(sheet.querySelector('pn-banner'));

  it('shows the initials, where they come from, the note on trademarks and what fits', async () => {
    const { sheet } = await open();
    const avatar = sheet.querySelector('pn-avatar');
    expect(avatar?.getAttribute('aria-label')).toBe('ING');
    expect(avatar?.classList).toContain('pn-avatar-lg');
    expect(textOf(avatar)).toBe('I');
    expect(textOf(sheet.querySelector('pn-list-row .pn-row-value'))).toBe('Initials');
    expect(textOf(sheet)).toContain('Logos are trademarks of their owners.');
    expect(textOf(sheet)).toContain('PNG, JPEG or WebP, at most 2 MB.');
    expect(button(sheet, 'Remove own logo')).toBeUndefined();
    expect(input(sheet).accept).toBe('image/png,image/jpeg,image/webp');
  });

  it('shows an own logo, to replace or remove', async () => {
    const { sheet } = await open({ ing: 'v1' });
    expect(picture(sheet)).toBe(`${PUT.url}?v=v1`);
    expect(textOf(sheet.querySelector('pn-list-row .pn-row-value'))).toBe('Own logo');
    expect(button(sheet, 'Replace logo')).toBeDefined();
    expect(button(sheet, 'Remove own logo')).toBeDefined();
  });

  it('opens the picker of the device', async () => {
    const { sheet } = await open();
    const picker = vi.spyOn(input(sheet), 'click').mockImplementation(() => undefined);
    click(sheet, 'Upload logo');
    expect(picker).toHaveBeenCalledOnce();
  });

  it('uploads the file once and then shows the picture of the server', async () => {
    const show = toast();
    const { sheet, refresh } = await open();
    const file = imageFile();
    pick(sheet, file);
    await refresh();
    // Nothing of the file that nobody has checked is shown.
    expect(picture(sheet)).toBeNull();
    expect(button(sheet, 'Upload logo')?.disabled).toBe(true);
    pick(sheet);
    await answerCsrf();
    blur();
    const put = http().expectOne(PUT);
    expect(put.request.body).toBe(file);
    put.flush(bankInfo('ing', 'v2'));
    await refresh();
    expect(picture(sheet)).toBe(`${PUT.url}?v=v2`);
    expect(show).toHaveBeenCalledWith('Logo of ING uploaded', { tone: 'success' });
    await vi.waitFor(() => expect(focused()).toBe('Replace logo'));
  });

  it('takes a file of exactly the limit and refuses a larger one without sending it', async () => {
    const limit = BANK_LOGO_MAX_MEGABYTES * 1024 * 1024;
    const { sheet, refresh } = await open();
    pick(sheet, imageFile(limit + 1));
    await refresh();
    expect(banner(sheet)).toBe('Not saved The image is too large. Choose one of at most 2 MB.');
    http().expectNone(PUT);

    pick(sheet, imageFile(limit));
    await refresh();
    expect(sheet.querySelector('pn-banner')).toBeNull();
    await answerCsrf();
    http().expectOne(PUT).flush(bankInfo('ing', 'v1'));
    await refresh();
  });

  it.each([
    [413, ErrorCode.IMAGE_TOO_LARGE, { maxMegabytes: 2 }, 'at most 2 MB'],
    [415, ErrorCode.IMAGE_TYPE_UNSUPPORTED, {}, 'Choose a PNG, JPEG or WebP'],
    [422, ErrorCode.IMAGE_DIMENSIONS_TOO_LARGE, { maxSide: 4096 }, 'at most 4096 wide and high'],
    [422, ErrorCode.IMAGE_UNREADABLE, {}, 'The image is damaged.'],
    [503, ErrorCode.IMAGE_BUSY, {}, 'Another image is being processed.'],
  ])('says why the API refused the file: %s %s', async (status, code, params, text) => {
    const { sheet, refresh } = await open({ ing: 'v1' });
    pick(sheet);
    await answerCsrf();
    blur();
    http()
      .expectOne(PUT)
      .flush({ ...problem(status, code), params }, { status, statusText: 'Error' });
    await refresh();
    expect(banner(sheet)).toContain(text);
    expect(picture(sheet)).toBe(`${PUT.url}?v=v1`);
    await vi.waitFor(() => expect(focused()).toBe('Replace logo'));
    http().expectNone(banksUrl());
  });

  it('says how long to wait after too many uploads', async () => {
    const { sheet, refresh } = await open();
    pick(sheet);
    await answerCsrf();
    failWith(PUT, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '120' } });
    await refresh();
    expect(banner(sheet)).toContain('Try again in 2 minutes.');
  });

  it('says that the right is missing (403)', async () => {
    const { sheet, refresh } = await open();
    pick(sheet);
    await answerCsrf();
    failWith(PUT, 403, ErrorCode.FORBIDDEN);
    await answerRefresh(user());
    await refresh();
    expect(banner(sheet)).toContain('You don’t have permission for this in this household.');
  });

  it('closes when the household is gone (404)', async () => {
    const show = toast();
    const { sheet, ref } = await open();
    pick(sheet);
    await answerCsrf();
    failWith(PUT, 404, ErrorCode.NOT_FOUND);
    await answerRefresh(user());
    await expect(ref.closed).resolves.toBeUndefined();
    http()
      .match(banksUrl())
      .forEach((read) => read.flush(bankList()));
    expect(show).toHaveBeenCalledWith('This household is no longer available to you.', {
      tone: 'warning',
    });
  });

  describe('“Remove own logo”', () => {
    const answer = (confirmed: boolean) =>
      vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(confirmed);

    it('asks, then brings the initials back', async () => {
      const show = toast();
      const { sheet, refresh } = await open({ ing: 'v1' });
      const asked = answer(true);
      click(sheet, 'Remove own logo');
      await answerCsrf();
      expect(asked).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Remove the logo of ING?', kind: 'destructive' }),
      );
      blur();
      http().expectOne(DELETE).flush(null, { status: 204, statusText: 'No Content' });
      await refresh();
      expect(picture(sheet)).toBeNull();
      expect(button(sheet, 'Remove own logo')).toBeUndefined();
      expect(show).toHaveBeenCalledWith('Logo of ING removed', { tone: 'success' });
      // Its button is gone.
      await vi.waitFor(() => expect(focused()).toBe('Upload logo'));
    });

    it('removes nothing on Cancel', async () => {
      const { sheet, refresh } = await open({ ing: 'v1' });
      answer(false);
      click(sheet, 'Remove own logo');
      await refresh();
      http().expectNone(DELETE);
    });

    it('says why it failed, with the focus back on its button', async () => {
      const { sheet, refresh } = await open({ ing: 'v1' });
      answer(true);
      click(sheet, 'Remove own logo');
      await answerCsrf();
      blur();
      failWith(DELETE, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(banner(sheet)).toContain('Something went wrong.');
      await vi.waitFor(() => expect(focused()).toBe('Remove own logo'));
    });
  });

  describe('closed while a file is on its way', () => {
    it('finishes the upload and says so in a toast', async () => {
      const show = toast();
      const { sheet, ref, refresh } = await open();
      pick(sheet);
      await answerCsrf();
      ref.close();
      await refresh();
      http().expectOne(PUT).flush(bankInfo('ing', 'v1'));
      await refresh();
      expect(show).toHaveBeenCalledWith('Logo of ING uploaded', { tone: 'success' });
    });

    it('says in a toast why it failed', async () => {
      const show = toast();
      const { sheet, ref, refresh } = await open();
      pick(sheet);
      await answerCsrf();
      ref.close();
      await refresh();
      failWith(PUT, 422, ErrorCode.IMAGE_UNREADABLE);
      await refresh();
      expect(show).toHaveBeenCalledWith('The image is damaged. Choose another one.', {
        tone: 'danger',
      });
    });

    it('closes by itself when another household becomes active, and shows nothing of it there', async () => {
      const { sheet, ref, refresh } = await open();
      pick(sheet);
      await answerCsrf();
      const switched = TestBed.inject(HouseholdsService).switchTo(SHARED_ID);
      await settle();
      await answerSwitch(user(SHARED_ID));
      await switched;
      await refresh();
      await expect(ref.closed).resolves.toBeUndefined();
      http().expectOne(PUT).flush(bankInfo('ing', 'v1'));
      http().expectOne(banksUrl(SHARED_ID)).flush(bankList());
      await refresh();
    });
  });

  it('is read-only offline and says why', async () => {
    const { sheet, refresh } = await open({ ing: 'v1' });
    TestBed.inject(Connectivity).lost();
    await refresh();
    const upload = button(sheet, 'Replace logo');
    expect(upload?.disabled).toBe(true);
    expect(button(sheet, 'Remove own logo')?.disabled).toBe(true);
    const reason = sheet.querySelector(`[id="${upload?.getAttribute('aria-describedby')}"]`);
    expect(textOf(reason)).toContain('You are offline.');
    pick(sheet);
    await refresh();
    http().expectNone(PUT);
  });

  it('keeps the file over D02 and uploads it after the sign-in (E5)', async () => {
    const { sheet, refresh } = await open();
    const file = imageFile();
    pick(sheet, file);
    await answerCsrf('old');
    failWith(PUT, 401, ErrorCode.UNAUTHENTICATED);
    await settle();
    const relogin = TestBed.inject(ReloginService);
    expect(relogin.open()).toBe(true);
    const signedIn = relogin.signIn('my password 123');
    await settle();
    http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
    await answerCsrf('new');
    http().expectOne('/api/auth/me').flush(user());
    await signedIn;
    await settle();
    const again = http().expectOne(PUT);
    expect(again.request.body).toBe(file);
    again.flush(bankInfo('ing', 'v1'));
    await refresh();
    expect(picture(sheet)).toBe(`${PUT.url}?v=v1`);
  });

  it('closes without a word when the session ends', async () => {
    const show = toast();
    const { sheet, ref, refresh } = await open();
    pick(sheet);
    await answerCsrf();
    http().expectOne(PUT);
    const signedOut = TestBed.inject(SessionService).signOut();
    await settle();
    http().expectOne('/api/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    await signedOut;
    await refresh();
    await expect(ref.closed).resolves.toBeUndefined();
    expect(show).not.toHaveBeenCalled();
  });
});
