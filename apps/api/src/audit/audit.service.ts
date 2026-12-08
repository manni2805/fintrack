import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock.js';
import { uuidv7 } from '../common/uuid.js';

/** The security events FinTrack records so far (ADR 0012). */
export type AuditAction =
  | 'setup.completed'
  | 'auth.signIn.succeeded'
  | 'auth.signIn.failed'
  | 'auth.signOut'
  | 'auth.password.rehashed'
  | 'rateLimit.exceeded';

/** Why a sign-in failed; only in the audit log, never in the answer. */
export type SignInFailure = 'unknown_account' | 'wrong_password' | 'unknown_pepper';

export interface AuditEntry {
  action: AuditAction;
  actorUserId?: string | null;
  householdId?: string | null;
  target?: { type: 'app_user'; id: string } | null;
  /**
   * Plain facts only: never a password, hash, token, e-mail address, amount or note (data model:
   * audit_event). The client address is allowed (ADR 0020).
   */
  meta?: Readonly<Record<string, string | number | boolean | null>>;
}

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
}
