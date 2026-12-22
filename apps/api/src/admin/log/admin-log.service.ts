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
  AdminLogQueryDto,
} from './admin-log.dto.js';
import { decodeLogCursor, encodeLogCursor } from './log-cursor.js';
import { LOGGED_ACTIONS, loggedCondition } from './logged-actions.js';

const PAGE_SIZE = 30;

/** Only these parts of `meta` leave the database; they can have any type. */
interface EventRow {
  id: string;
  occurred_at: Date;
  /** `occurred_at` for the cursor: a `Date` has no microseconds. */
  position: string;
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

  /**
   * One page, newest first. The cursor is a place in that order, not an entry, so it also works when
   * its entry is gone. What is past the retention is not shown, even before it is deleted.
   */
  async list({ group, userId, cursor }: AdminLogQueryDto): Promise<AdminLogPageDto> {
    const values: unknown[] = [];
    /** Adds a parameter of the query and returns its placeholder. */
    const parameter = (value: unknown) => `$${values.push(value)}`;
    const conditions = [
      `e.occurred_at >= ${parameter(auditRetentionStart(this.clock.now()))}`,
      loggedCondition(group),
    ];
    const after = cursor === undefined ? null : decodeLogCursor(cursor);
    if (after !== null) {
      const at = parameter(after.at);
      const id = parameter(after.id);
      conditions.push(`(e.occurred_at, e.id) < (${at}::timestamptz, ${id}::uuid)`);
    }
    if (userId !== undefined) {
      const user = `${parameter(userId)}::uuid`;
      conditions.push(
        `(e.actor_user_id = ${user} OR (e.target_type = 'app_user' AND e.target_id = ${user}))`,
      );
    }
    const rows = (await this.dataSource.query(
      `SELECT e.id, e.occurred_at, e.action,
              to_char(e.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS position,
              e.actor_user_id AS actor_id, actor.name AS actor_name,
              CASE WHEN e.target_type = 'app_user' THEN e.target_id END AS target_id,
              target.name AS target_name,
              e.meta->'origin' AS origin, e.meta->'ip' AS ip,
              e.meta->'registrationMode' AS registration_mode,
              e.meta->'householdInviteSignup' AS household_invite_signup
         FROM audit_event e
         LEFT JOIN app_user actor ON actor.id = e.actor_user_id
         LEFT JOIN app_user target ON e.target_type = 'app_user' AND target.id = e.target_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY e.occurred_at DESC, e.id DESC
        LIMIT ${PAGE_SIZE + 1}`,
      values,
    )) as EventRow[];
    const page = rows.slice(0, PAGE_SIZE);
    const last = rows.length > PAGE_SIZE ? page.at(-1) : undefined;
    return {
      items: page.map(toDto),
      nextCursor: last === undefined ? null : encodeLogCursor({ at: last.position, id: last.id }),
    };
  }
}
