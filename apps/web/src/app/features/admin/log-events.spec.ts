import type { AdminLogAction, AdminLogEntry } from '@fintrack/shared';
import { PN_ICON_PATHS } from '@manni2805/pane';
import en from '../../../../public/i18n/en.json';
import { logEntry } from '../../../testing/admin';
import { FINTRACK_ICONS } from '../../core/icons/fintrack-icons';
import { accountOf, doneBy, eventOf, personOf } from './log-events';

const ID = '66666666-6666-4666-8666-666666666666';
const MIA = { id: ID, name: 'Mia Kraus' };
const ADA = { id: '77777777-7777-4777-8777-777777777777', name: 'Ada Admin' };
const GONE = { id: ID, name: null };
const DELETED = { key: 'deleted' };

describe('events of the log', () => {
  const table: [AdminLogAction, string, string][] = [
    ['auth.signIn.succeeded', 'Sign-in', 'log-in'],
    ['auth.signIn.failed', 'Sign-in failed', 'alert'],
    ['auth.mfa.failed', 'Wrong code', 'alert'],
    ['auth.signUp', 'User account created', 'user-plus'],
    ['setup.completed', 'User account created', 'user-plus'],
    ['auth.account.deleted', 'User account deleted', 'trash'],
    ['admin.user.deactivated', 'User account deactivated', 'lock'],
    ['admin.user.activated', 'User account activated', 'check-circle'],
    ['auth.password.resetLinkCreated', 'Password link created', 'key'],
    ['auth.mfa.reset', 'Second factor reset', 'shield'],
    ['auth.session.ended', 'Signed out everywhere', 'logout'],
    ['admin.registration.updated', 'Sign-up changed', 'user-plus'],
    ['invitation.app.created', 'Invitation created', 'mail'],
    ['invitation.app.revoked', 'Invitation withdrawn', 'close'],
    ['admin.role.transferred', 'Administrator changed', 'arrow-left-right'],
    ['admin.mail.tested', 'Test mail sent', 'mail'],
  ];

  it.each(table)('%s is “%s” with the icon %s', (action, title, icon) => {
    const event = eventOf(action);
    const titles: Record<string, string> = en.admin.log.event;
    expect(titles[event.title!]).toBe(title);
    expect(event.icon).toBe(icon);
    expect(icon in PN_ICON_PATHS || icon in FINTRACK_ICONS).toBe(true);
    expect(event.failed).toBe(icon === 'alert');
  });

  it.each(['admin.something.new', 'toString'])('has no title for %s', (action) => {
    expect(eventOf(action)).toEqual({
      title: null,
      icon: 'history',
      failed: false,
      administration: false,
    });
  });
});

describe('people of the log', () => {
  const entry = (action: string, overrides: Partial<AdminLogEntry> = {}) =>
    logEntry({ action: action as AdminLogAction, ...overrides });

  it('names the account an event is about', () => {
    expect(accountOf(entry('auth.signIn.failed', { subject: MIA }))).toEqual({ name: 'Mia Kraus' });
    const reset = entry('auth.mfa.reset', { subject: MIA, actor: ADA });
    expect(personOf(reset)).toEqual({ name: 'Mia Kraus' });
  });

  it('says that an account is deleted', () => {
    for (const action of ['auth.signIn.failed', 'admin.user.deactivated']) {
      expect(accountOf(entry(action, { subject: GONE }))).toEqual(DELETED);
    }
  });

  it.each([
    'auth.signIn.succeeded',
    'auth.mfa.failed',
    'auth.signUp',
    'setup.completed',
    'auth.account.deleted',
  ])('takes %s without an account for a deleted one', (action) => {
    expect(accountOf(entry(action))).toEqual(DELETED);
  });

  it('knows an unknown account only for a failed sign-in', () => {
    expect(accountOf(entry('auth.signIn.failed'))).toEqual({ key: 'unknown' });
  });

  it.each([
    'admin.registration.updated',
    'invitation.app.created',
    'invitation.app.revoked',
    'admin.mail.tested',
  ])('shows who did %s, which is about no account', (action) => {
    const done = entry(action, { actor: ADA });
    expect(accountOf(done)).toBeNull();
    expect(personOf(done)).toEqual({ name: 'Ada Admin' });
    expect(personOf(entry(action, { origin: 'cli' }))).toEqual({ key: 'commandLine' });
    expect(personOf(entry(action))).toEqual(DELETED);
  });

  it.each([
    'auth.signIn.succeeded',
    'auth.signIn.failed',
    'auth.mfa.failed',
    'auth.signUp',
    'setup.completed',
  ])('does not say who did %s', (action) => {
    expect(doneBy(entry(action, { subject: MIA, actor: MIA }))).toBeNull();
  });

  it('says who did it in the administration', () => {
    const deleted = (overrides: Partial<AdminLogEntry>) =>
      doneBy(entry('auth.account.deleted', { subject: GONE, ...overrides }));
    expect(deleted({ actor: ADA })).toEqual({ name: 'Ada Admin' });
    // Also when somebody deleted the own account.
    expect(deleted({})).toEqual(DELETED);
    expect(deleted({ origin: 'admin' })).toEqual(DELETED);
    expect(doneBy(entry('auth.mfa.reset', { subject: MIA, origin: 'cli' }))).toEqual({
      key: 'commandLine',
    });
  });

  it('claims nothing about an action it does not know', () => {
    expect(personOf(entry('admin.something.new'))).toBeNull();
    expect(personOf(entry('admin.something.new', { actor: ADA }))).toEqual({ name: 'Ada Admin' });
  });
});
