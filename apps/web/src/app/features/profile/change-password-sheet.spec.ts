import { TestBed } from '@angular/core/testing';
import { ErrorCode, type SessionInfo } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane';
import { loadPages } from '../../../testing/load-pages';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  answerCsrf,
  click,
  expectAnnouncedEachTime,
  failWith,
  field,
  fieldOf,
  focused,
  http,
  openSignedIn,
  provideTestApp,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/auth/session.service';

const current: SessionInfo = {
  publicId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  createdAt: '2026-12-01T08:00:00.000Z',
  lastSeenAt: '2026-12-10T09:00:00.000Z',
  userAgent: null,
  current: true,
};

describe('B25 change password', () => {
  loadPages(routes, 'profile');
  withoutLoadingStates();
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => {
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  async function openSheet() {
    const page = await openSignedIn('/profile', [current]);
    const row = [...page.root.querySelectorAll('pn-list-row')].find(
      (r) => textOf(r) === 'Change password',
    );
    row?.querySelector('button')?.click();
    await page.refresh();
    const sheet = document.body.querySelector<HTMLElement>('.pn-sheet')!;
    return { ...page, sheet };
  }

  it('refuses different new passwords without asking the API', async () => {
    const { sheet, refresh } = await openSheet();
    expect(textOf(sheet)).toContain('Change password');
    typeInto(sheet, 'currentPassword', 'old password 123');
    typeInto(sheet, 'newPassword', 'new password 1234');
    typeInto(sheet, 'repeatPassword', 'new password 12345');
    await refresh();
    click(sheet, 'Change password');
    await refresh();
    expect(textOf(fieldOf(sheet, 'repeatPassword'))).toContain('The passwords don’t match.');
    http().expectNone('/api/auth/password');
    expect(focused()).toBe('repeatPassword');
  });

  it('does not send an empty current password, which would count as a wrong one', async () => {
    const { sheet, refresh } = await openSheet();
    typeInto(sheet, 'newPassword', 'new password 1234');
    typeInto(sheet, 'repeatPassword', 'new password 12345');
    await refresh();
    await expectAnnouncedEachTime(sheet, 'Fill in this field.', () =>
      click(sheet, 'Change password'),
    );
    http().expectNone('/api/auth/password');
    expect(textOf(fieldOf(sheet, 'currentPassword'))).toContain('Fill in this field.');
    expect(textOf(fieldOf(sheet, 'repeatPassword'))).toContain('The passwords don’t match.');
    expect(document.activeElement).toBe(sheet.querySelector('input[name="currentPassword"]'));
  });

  it('shows a wrong current password and a common new one at their fields', async () => {
    const { sheet, refresh } = await openSheet();
    typeInto(sheet, 'currentPassword', 'wrong password 1');
    typeInto(sheet, 'newPassword', 'password12345');
    typeInto(sheet, 'repeatPassword', 'password12345');
    await refresh();
    click(sheet, 'Change password');
    await answerCsrf();
    failWith({ method: 'PUT', url: '/api/auth/password' }, 400, ErrorCode.VALIDATION_FAILED, {
      errors: {
        currentPassword: field('CURRENT_PASSWORD_INCORRECT'),
        newPassword: field('PASSWORD_TOO_COMMON'),
      },
    });
    await refresh();
    expect(textOf(fieldOf(sheet, 'currentPassword'))).toContain(
      'The current password is incorrect.',
    );
    expect(textOf(fieldOf(sheet, 'newPassword'))).toContain('This password is too common.');
    expect(focused()).toBe('currentPassword');
  });

  it('returns to the button when no field is to blame', async () => {
    const { sheet, refresh } = await openSheet();
    for (const name of ['currentPassword', 'newPassword', 'repeatPassword']) {
      typeInto(sheet, name, 'a long password 1');
    }
    await refresh();
    click(sheet, 'Change password');
    await answerCsrf();
    failWith({ method: 'PUT', url: '/api/auth/password' }, 429, ErrorCode.RATE_LIMITED);
    await refresh();
    expect(focused()).toBe('Change password');
  });

  it('changes the password, fetches the token of the new session and closes', async () => {
    const { sheet, refresh } = await openSheet();
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    typeInto(sheet, 'currentPassword', 'old password 123');
    typeInto(sheet, 'newPassword', 'new password 1234');
    typeInto(sheet, 'repeatPassword', 'new password 1234');
    await refresh();
    click(sheet, 'Change password');
    await answerCsrf('old');
    const request = http().expectOne({ method: 'PUT', url: '/api/auth/password' });
    expect(request.request.body).toEqual({
      currentPassword: 'old password 123',
      newPassword: 'new password 1234',
    });
    request.flush(null, { status: 204, statusText: 'No Content' });
    await answerCsrf('rotated');
    await refresh();
    expect(toast).toHaveBeenCalledWith('Password changed', expect.anything());
  });

  it('closes and drops the input when the session ends here (D01, E5)', async () => {
    const { sheet, refresh } = await openSheet();
    typeInto(sheet, 'currentPassword', 'old password 123');
    TestBed.inject(SessionService).endLocally();
    // PnSheet removes the sheet after its closing animation (380 ms).
    await new Promise((resolve) => setTimeout(resolve, 400));
    await refresh();
    expect(document.body.querySelector('.pn-sheet input[name="currentPassword"]')).toBeNull();
  });
});
