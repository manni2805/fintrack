import { type AdminLogAction, REGISTRATION_MODES } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { auditRetentionStart } from '../../audit/audit.service.js';
import { CLOCK, type Clock } from '../../common/clock.js';
import type {
  AdminLogChangesDto,
  AdminLogEntryDto,
  AdminLogPageDto,
  AdminLogPersonDto,
} from './admin-log.dto.js';
import { LOGGED_ACTIONS, loggedCondition } from './logged-actions.js';

const PAGE_SIZE = 30;

/** Only these parts of `meta` leave the database; they can have any type. */
interface EventRow {
  id: string;
  occurred_at: Date;
  action: AdminLogAction;
  actor_id: string | null;
  actor_name: string | null;
  /** The target, if it is an account. */
  target_id: string | null;
  target_name: string | null;
  origin: unknown;
  ip: unknown;
  registration_mode: unknown;
  household_invite_signup: unknown;
}

const isMode = (value: unknown) => REGISTRATION_MODES.find((mode) => mode === value) !== undefined;
const isBoolean = (value: unknown) => typeof value === 'boolean';

/** A recorded change if both of its values fit, otherwise `undefined`. */
function changeOf<T>(
  value: unknown,
  fits: (value: unknown) => boolean,
): { from: T; to: T } | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { from, to } = value as { from?: unknown; to?: unknown };
  return fits(from) && fits(to) ? { from: from as T, to: to as T } : undefined;
}

function changesOf(row: EventRow): AdminLogChangesDto | null {
  if (row.action !== 'admin.registration.updated') return null;
  const registrationMode = changeOf<'open' | 'invite' | 'closed'>(row.registration_mode, isMode);
  const householdInviteSignup = changeOf<boolean>(row.household_invite_signup, isBoolean);
  if (registrationMode === undefined && householdInviteSignup === undefined) return null;
  return {
    ...(registrationMode && { registrationMode }),
    ...(householdInviteSignup && { householdInviteSignup }),
  };
}

const personOf = (id: string | null, name: string | null): AdminLogPersonDto | null =>
  id === null ? null : { id, name };

function toDto(row: EventRow): AdminLogEntryDto {
  const actor = personOf(row.actor_id, row.actor_name);
  const target = personOf(row.target_id, row.target_name);
  return {
    id: row.id,
    occurredAt: row.occurred_at.toISOString(),
    action: row.action,
    subject: target ?? (LOGGED_ACTIONS[row.action].aboutActor === true ? actor : null),
    actor,
    origin: row.origin === 'cli' || row.origin === 'admin' ? row.origin : null,
    ip: typeof row.ip === 'string' ? row.ip : null,
    changes: changesOf(row),
  };
}

/** Reads the audit log for the administrator (S35, B37): only what `LOGGED_ACTIONS` lists. */
@Injectable()
export class AdminLogService {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The newest events. What is past the retention is not shown, even before it is deleted. */
  async list(): Promise<AdminLogPageDto> {
    const rows = (await this.dataSource.query(
      `SELECT e.id, e.occurred_at, e.action,
              e.actor_user_id AS actor_id, actor.name AS actor_name,
              CASE WHEN e.target_type = 'app_user' THEN e.target_id END AS target_id,
              target.name AS target_name,
              e.meta->'origin' AS origin, e.meta->'ip' AS ip,
              e.meta->'registrationMode' AS registration_mode,
              e.meta->'householdInviteSignup' AS household_invite_signup
         FROM audit_event e
         LEFT JOIN app_user actor ON actor.id = e.actor_user_id
         LEFT JOIN app_user target ON e.target_type = 'app_user' AND target.id = e.target_id
        WHERE e.occurred_at >= $1 AND ${loggedCondition()}
        ORDER BY e.occurred_at DESC, e.id DESC
        LIMIT ${PAGE_SIZE}`,
      [auditRetentionStart(this.clock.now())],
    )) as EventRow[];
    return { items: rows.map(toDto) };
  }
}
