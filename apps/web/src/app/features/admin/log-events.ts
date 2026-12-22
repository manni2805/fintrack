import type { AdminLogAction, AdminLogEntry } from '@fintrack/shared';

/** How the log shows an event. */
export interface LogEvent {
  /** Below `admin.log.event`; `null` for an action this app does not know: its identifier is shown. */
  title: string | null;
  icon: string;
  /** A failed attempt. */
  failed: boolean;
  /** An event of the group “Administration”: the entry says who did it (B37). */
  administration: boolean;
}

const EVENTS: Readonly<Record<AdminLogAction, readonly [title: string, icon: string]>> = {
  'auth.signIn.succeeded': ['signIn', 'log-in'],
  'auth.signIn.failed': ['signInFailed', 'alert'],
  'auth.mfa.failed': ['wrongCode', 'alert'],
  'auth.signUp': ['accountCreated', 'user-plus'],
  'setup.completed': ['accountCreated', 'user-plus'],
  'auth.account.deleted': ['accountDeleted', 'trash'],
  'admin.user.deactivated': ['accountDeactivated', 'lock'],
  'admin.user.activated': ['accountActivated', 'check-circle'],
  'auth.password.resetLinkCreated': ['passwordLinkCreated', 'key'],
  'auth.mfa.reset': ['secondFactorReset', 'shield'],
  'auth.session.ended': ['signedOutEverywhere', 'logout'],
  'admin.registration.updated': ['signUpChanged', 'user-plus'],
  'invitation.app.created': ['invitationCreated', 'mail'],
  'invitation.app.revoked': ['invitationWithdrawn', 'close'],
  'admin.role.transferred': ['administratorChanged', 'arrow-left-right'],
  'admin.mail.tested': ['testMailSent', 'mail'],
};

const FAILED: readonly string[] = ['auth.signIn.failed', 'auth.mfa.failed'];
const OF_ONESELF: readonly string[] = [
  'auth.signIn.succeeded',
  'auth.signIn.failed',
  'auth.mfa.failed',
  'auth.signUp',
  'setup.completed',
];
/** Always about an account; without one it has been deleted. */
const ABOUT_AN_ACCOUNT: readonly string[] = [
  'auth.signIn.succeeded',
  'auth.mfa.failed',
  'auth.signUp',
  'setup.completed',
  'auth.account.deleted',
];

/** A newer API can have actions this app does not know. */
export function eventOf(action: string): LogEvent {
  const known = Object.hasOwn(EVENTS, action) ? EVENTS[action as AdminLogAction] : null;
  return {
    title: known?.[0] ?? null,
    icon: known?.[1] ?? 'history',
    failed: FAILED.includes(action),
    administration: known !== null && !OF_ONESELF.includes(action),
  };
}

/** Somebody in the log: a name, or a key below `admin.log.who`. */
export type LogPerson = { name: string } | { key: 'deleted' | 'unknown' | 'commandLine' };

/** The account an event is about; `null` if it is about none. */
export function accountOf({ action, subject }: AdminLogEntry): LogPerson | null {
  if (subject) return subject.name === null ? { key: 'deleted' } : { name: subject.name };
  // Only here an address was typed that has no account.
  if (action === 'auth.signIn.failed') return { key: 'unknown' };
  return ABOUT_AN_ACCOUNT.includes(action) ? { key: 'deleted' } : null;
}

/** Who did it, for the group “Administration” and as far as an unknown action says it. */
export function doneBy({ action, actor, origin }: AdminLogEntry): LogPerson | null {
  const { administration, title } = eventOf(action);
  if (!administration && title !== null) return null;
  if (actor) return actor.name === null ? { key: 'deleted' } : { name: actor.name };
  if (origin === 'cli') return { key: 'commandLine' };
  return administration ? { key: 'deleted' } : null;
}

/** The person in the row of S35: the account, otherwise who did it. */
export const personOf = (entry: AdminLogEntry): LogPerson | null =>
  accountOf(entry) ?? doneBy(entry);
