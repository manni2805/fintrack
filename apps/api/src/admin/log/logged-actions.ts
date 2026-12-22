import type { AdminLogAction, AdminLogGroup } from '@fintrack/shared';

export interface LoggedAction {
  group: AdminLogGroup;
  /**
   * The event is about who did it, because it has no account as its target. Otherwise an event
   * without such a target is about nobody.
   */
  aboutActor?: true;
  /**
   * For an action that is recorded in more cases than its label says: SQL on the row `e` of
   * `audit_event`. Constants only, never a value of a request.
   */
  onlyIf?: string;
}

/**
 * The events the administrator sees in the log (S35, ADR 0030), and nothing else: this is the only
 * place that decides it. Household, sharing and export events stay out, because they would show who
 * shares a household or uses which area.
 */
export const LOGGED_ACTIONS: Readonly<Record<AdminLogAction, LoggedAction>> = {
  'auth.signIn.succeeded': { group: 'signIn', aboutActor: true },

  'auth.signIn.failed': { group: 'failed' },
  // “Wrong code”; a wrong password is recorded as well.
  'auth.mfa.failed': {
    group: 'failed',
    aboutActor: true,
    onlyIf: `e.meta->>'reason' = 'wrong_code'`,
  },

  'auth.signUp': { group: 'signUp', aboutActor: true },
  'setup.completed': { group: 'signUp', aboutActor: true },

  'auth.account.deleted': { group: 'administration' },
  'admin.user.deactivated': { group: 'administration' },
  'admin.user.activated': { group: 'administration' },
  // Not the link by mail that somebody asked for (`self`).
  'auth.password.resetLinkCreated': {
    group: 'administration',
    onlyIf: `e.meta->>'origin' IN ('admin', 'cli')`,
  },
  'auth.mfa.reset': { group: 'administration' },
  // “Signed out everywhere”; people also end single sessions of their own.
  'auth.session.ended': { group: 'administration', onlyIf: `e.target_type = 'app_user'` },
  'admin.registration.updated': { group: 'administration' },
  'invitation.app.created': { group: 'administration' },
  'invitation.app.revoked': { group: 'administration' },
  'admin.role.transferred': { group: 'administration' },
  'admin.mail.tested': { group: 'administration' },
};

/** SQL that is true for the rows `e` of `audit_event` that the log shows, of one group or of all. */
export function loggedCondition(only?: AdminLogGroup): string {
  const cases = Object.entries(LOGGED_ACTIONS)
    .filter(([, { group }]) => only === undefined || group === only)
    .map(([action, { onlyIf }]) =>
      onlyIf === undefined ? `e.action = '${action}'` : `(e.action = '${action}' AND ${onlyIf})`,
    );
  return `(${cases.join(' OR ')})`;
}
