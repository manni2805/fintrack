import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import {
  answerCsrf,
  click,
  failWith,
  fieldOf,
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
      click(dialog, 'Sign in');
      await answerCsrf();
      failWith('/api/auth/login', 401, ErrorCode.INVALID_CREDENTIALS);
      await settle();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(textOf(fieldOf(dialog, 'password'))).toContain('Email or password is incorrect.');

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
  });
});
