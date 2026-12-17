import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import {
  answerCsrf,
  button,
  click,
  expectAnnouncedEachTime,
  failWith,
  fieldOf,
  focused,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { ReloginService } from '../../core/auth/relogin.service';
import { SessionService } from '../../core/auth/session.service';
import { ReloginDialog } from './relogin-dialog';

describe('D02 re-login dialog', () => {
  describe('D02 re-login dialog', () => {
    beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
    afterEach(() => http().verify());

    it('opens on a 401, shows the e-mail read-only and signs in with the password', async () => {
      await startSession({}, me());
      const fixture = TestBed.createComponent(ReloginDialog);
      document.body.append(fixture.nativeElement as HTMLElement);
      await fixture.whenStable();
      expect(document.body.querySelector('.ft-relogin')).toBeNull();

      const waiting = TestBed.inject(ReloginService).handle();
      fixture.detectChanges();
      await fixture.whenStable();
      const dialog = document.body.querySelector<HTMLElement>('.pn-dialog')!;
      expect(textOf(dialog)).toContain('Please sign in again');
      expect(textOf(dialog)).toContain('Your entries are kept until you sign in.');
      const email = dialog.querySelector<HTMLInputElement>('input[name="email"]');
      expect(email?.value).toBe('user@example.com');
      expect(email?.readOnly).toBe(true);
      const password = dialog.querySelector<HTMLInputElement>('input[name="password"]')!;
      await vi.waitFor(() => expect(document.activeElement).toBe(password));
      // The dialog centres its text; a label belongs to its field.
      expect(getComputedStyle(dialog.querySelector('.pn-field-label')!).textAlign).toBe('start');

      typeInto(dialog, 'password', 'wrong one 12345');
      button(dialog, 'Sign in')?.focus();
      click(dialog, 'Sign in');
      await answerCsrf();
      failWith('/api/auth/login', 401, ErrorCode.INVALID_CREDENTIALS);
      await settle();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(textOf(fieldOf(dialog, 'password'))).toContain('Email or password is incorrect.');
      expect(focused()).toBe('password');

      typeInto(dialog, 'password', 'right one 12345');
      click(dialog, 'Sign in');
      await settle();
      http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
      await answerCsrf('new');
      http().expectOne('/api/auth/me').flush(me());
      await expect(waiting).resolves.toBe(true);
      fixture.detectChanges();
      await fixture.whenStable();
      expect(document.body.querySelector('.ft-relogin')).toBeNull();
    });

    /** Opens D02 for a signed-in user and returns the dialog and the waiting promise. */
    async function open(lang: 'de' | 'en' = 'en') {
      await startSession({}, me({}, lang));
      const fixture = TestBed.createComponent(ReloginDialog);
      document.body.append(fixture.nativeElement as HTMLElement);
      const waiting = TestBed.inject(ReloginService).handle();
      fixture.detectChanges();
      await fixture.whenStable();
      const dialog = document.body.querySelector<HTMLElement>('.pn-dialog')!;
      return { dialog, waiting };
    }

    it('holds e-mail and password in a native form that "Sign in" submits (Pane 3.20.0)', async () => {
      const { dialog, waiting } = await open();
      const form = dialog.querySelector('form');
      expect(form?.querySelector('input[name="email"]')).not.toBeNull();
      expect(form?.querySelector('input[name="password"]')).not.toBeNull();
      const submitted = vi.fn();
      form?.addEventListener('submit', submitted);

      typeInto(dialog, 'password', 'right one 12345');
      click(dialog, 'Sign in');
      expect(submitted).toHaveBeenCalledOnce();
      await answerCsrf();
      http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
      await answerCsrf('new');
      http().expectOne('/api/auth/me').flush(me());
      await expect(waiting).resolves.toBe(true);
    });

    it('submits the form once with Enter in the password field', async () => {
      const { dialog, waiting } = await open();
      typeInto(dialog, 'password', 'right one 12345');
      const password = dialog.querySelector<HTMLInputElement>('input[name="password"]')!;
      password.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await answerCsrf();
      http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
      await answerCsrf('new');
      http().expectOne('/api/auth/me').flush(me());
      await expect(waiting).resolves.toBe(true);
    });

    it('does not send an empty password, which would count as a wrong one', async () => {
      const { dialog } = await open();
      await expectAnnouncedEachTime(dialog, 'Fill in this field.', () => click(dialog, 'Sign in'));
      http().expectNone('/api/auth/csrf');
      http().expectNone('/api/auth/login');
      expect(textOf(fieldOf(dialog, 'password'))).toContain('Fill in this field.');
      expect(document.activeElement).toBe(dialog.querySelector('input[name="password"]'));
      TestBed.inject(ReloginService).discard();
    });

    it('cannot discard the input while it signs in', async () => {
      const { dialog, waiting } = await open();
      const relogin = TestBed.inject(ReloginService);
      typeInto(dialog, 'password', 'wrong one 12345');
      click(dialog, 'Sign in');
      await answerCsrf();
      click(dialog, 'Discard input');
      expect(relogin.open()).toBe(true);
      expect(TestBed.inject(SessionService).user()).not.toBeNull();

      failWith('/api/auth/login', 401, ErrorCode.INVALID_CREDENTIALS);
      await settle();
      click(dialog, 'Discard input');
      await expect(waiting).resolves.toBe(false);
      expect(relogin.open()).toBe(false);
    });

    it.each([
      ['en', ['Discard input', 'Sign in']],
      ['de', ['Eingaben verwerfen', 'Anmelden']],
    ] as const)(
      'names the safe action after its consequence and puts it first (%s)',
      async (lang, labels) => {
        const { dialog } = await open(lang);
        const actions = [...dialog.querySelectorAll('.pn-dialog-action')].map((a) => textOf(a));
        expect(actions).toEqual(labels);
        expect(dialog.querySelector('.pn-dialog-action-primary')?.textContent?.trim()).toBe(
          labels[1],
        );
        TestBed.inject(ReloginService).discard();
      },
    );
  });
});
