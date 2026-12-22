import type { EntityManager } from 'typeorm';

/**
 * Whether the user is the one administrator of this instance (ADR 0030). The only answer to this
 * question, read from the database every time: the role can move while sessions go on.
 */
export async function isAdministrator(userId: string, manager: EntityManager): Promise<boolean> {
  const rows = (await manager.query('SELECT 1 FROM instance_settings WHERE admin_user_id = $1', [
    userId,
  ])) as unknown[];
  return rows.length === 1;
}
