import { ErrorCode } from '@fintrack/shared';
import type { EntityManager } from 'typeorm';
import { ApiException } from '../../http/api-exception.js';

/** 404: no account has this id. */
export const userNotFound = () => new ApiException(404, ErrorCode.NOT_FOUND);

/** 404 before a proof is asked for; the change looks again under its locks. */
export async function assertExists(userId: string, manager: EntityManager): Promise<void> {
  const rows = (await manager.query('SELECT 1 FROM app_user WHERE id = $1', [userId])) as unknown[];
  if (rows.length === 0) throw userNotFound();
}
