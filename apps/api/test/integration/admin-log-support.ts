import type { AdminLogEntry, AdminLogPage } from '@fintrack/shared';
import { expect } from 'vitest';
import type { AuditAction } from '../../src/audit/audit.service.js';
import { uuidv7 } from '../../src/common/uuid.js';
import type { AdminTestApp } from './admin-support.js';

export const LOG_PATH = '/api/admin/audit-events';

/** An event as it is in the database; `meta` may be what FinTrack never writes. */
export interface SeededEvent {
  action: AuditAction;
  id?: string;
  at?: Date | string;
  actor?: string;
  target?: [type: string, id: string];
  householdId?: string;
  meta?: unknown;
}

export async function seedEvent(t: AdminTestApp, event: SeededEvent): Promise<string> {
  const at = event.at ?? t.clock.now();
  const id = event.id ?? uuidv7(new Date(at));
  await t.dataSource.query(
    `INSERT INTO audit_event (id, occurred_at, actor_user_id, household_id, action, target_type,
                              target_id, meta)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      id,
      at,
      event.actor ?? null,
      event.householdId ?? null,
      event.action,
      event.target?.[0] ?? null,
      event.target?.[1] ?? null,
      JSON.stringify(event.meta ?? {}),
    ],
  );
  return id;
}

/** One page of the log, as the administrator. */
export async function readLog(
  t: AdminTestApp,
  query: Record<string, string> = {},
): Promise<AdminLogPage> {
  const response = await t.call({
    method: 'get',
    path: `${LOG_PATH}?${new URLSearchParams(query).toString()}`,
  });
  expect(response.status).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  return response.body as AdminLogPage;
}

export const idsOf = ({ items }: { items: AdminLogEntry[] }) => items.map(({ id }) => id);
