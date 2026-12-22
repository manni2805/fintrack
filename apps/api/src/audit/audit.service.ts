import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock.js';
import { uuidv7 } from '../common/uuid.js';

/**
 * The security events FinTrack records so far (ADR 0012, ADR 0011), and the exports of data. Whether
 * the administrator sees a new one is decided in `admin/log/logged-actions.ts`; its test asks.
 */
export const AUDIT_ACTIONS = [
  'setup.completed',
  'auth.signUp',
  'auth.signIn.succeeded',
  'auth.signIn.failed',
  'auth.signIn.mfaRequired',
  'auth.mfa.enrolled',
  'auth.mfa.recoveryCodeUsed',
  'auth.mfa.recoveryCodesRegenerated',
  'auth.mfa.authenticatorReplaced',
  'auth.mfa.turnedOff',
  'auth.mfa.reset',
  'auth.mfa.failed',
  'auth.signOut',
  'auth.password.rehashed',
  'auth.password.resetRequested',
  'auth.password.resetLinkCreated',
  'auth.password.reset',
  'auth.password.changed',
  'auth.password.changeFailed',
  'auth.account.deleted',
  'auth.account.deletionFailed',
  'auth.session.ended',
  'auth.session.endedOthers',
  'invitation.app.created',
  'invitation.app.revoked',
  'household.created',
  'household.updated',
  'household.dissolved',
  'household.member.updated',
  'household.member.left',
  'household.member.removed',
  'invitation.household.created',
  'invitation.household.renewed',
  'invitation.household.mailFailed',
  'invitation.household.revoked',
  'invitation.household.accepted',
  'exemption.shared',
  'exemption.unshared',
  'bookings.exported',
  'admin.role.transferred',
  'admin.user.deactivated',
  'admin.user.activated',
  'admin.proof.failed',
  'admin.registration.updated',
  'admin.mail.tested',
  'rateLimit.exceeded',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** What an audit event is about (`audit_event.target_type`). */
export type AuditTargetType =
  | 'app_user'
  | 'app_invitation'
  | 'user_session'
  | 'household'
  | 'household_invitation'
  | 'exemption_holder';

/** Why a sign-in failed; the answer tells `deactivated` only, and only after the right password. */
export type SignInFailure =
  'unknown_account' | 'wrong_password' | 'unknown_pepper' | 'no_password' | 'deactivated';

type AuditValue = string | number | boolean | null;

/** A setting before and after a change. */
export interface AuditChange {
  from: AuditValue;
  to: AuditValue;
}

export interface AuditEntry {
  action: AuditAction;
  actorUserId?: string | null;
  householdId?: string | null;
  target?: { type: AuditTargetType; id: string } | null;
  /**
   * Plain facts only: never a password, hash, token, one-time or recovery code, e-mail address, amount or note (data model:
   * audit_event). The client address is allowed (ADR 0020).
   */
  meta?: Readonly<Record<string, AuditValue | AuditChange>>;
}

/**
 * How long audit events are kept (data model: audit_event). They hold client addresses, which are
 * personal data, so they are not kept longer than an investigation of an incident plausibly needs.
 */
export const AUDIT_RETENTION_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Events before this are past the retention, also while they are not deleted yet. */
export const auditRetentionStart = (now: Date): Date =>
  new Date(now.getTime() - AUDIT_RETENTION_DAYS * DAY_MS);

/** Writes rows of `audit_event`, inside the caller's transaction when one is given. */
@Injectable()
export class AuditService {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async record(entry: AuditEntry, manager: EntityManager = this.dataSource.manager): Promise<void> {
    const now = this.clock.now();
    await manager.query(
      `INSERT INTO audit_event (id, occurred_at, actor_user_id, household_id, action, target_type,
                                target_id, meta)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        uuidv7(now),
        now,
        entry.actorUserId ?? null,
        entry.householdId ?? null,
        entry.action,
        entry.target?.type ?? null,
        entry.target?.id ?? null,
        JSON.stringify(entry.meta ?? {}),
      ],
    );
  }

  /** Deletes events older than the retention; returns how many rows went. */
  async deleteExpired(): Promise<number> {
    const before = auditRetentionStart(this.clock.now());
    const [, count] = (await this.dataSource.query(
      'DELETE FROM audit_event WHERE occurred_at < $1',
      [before],
    )) as [unknown, number];
    return count;
  }
}
