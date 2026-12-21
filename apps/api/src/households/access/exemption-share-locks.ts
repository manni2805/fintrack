import type { EntityManager } from 'typeorm';

/**
 * Locks shares of exemption holders before a transaction deletes them, by household and holder
 * (data model: exemption_share). Deleting a person (their holders go) holds the lock of the owning
 * household, ending a membership or a household that of the shared one: both can reach the same
 * shares, and in different orders they would wait for each other in a circle.
 *
 * `condition` is SQL of the caller over `exemption_share s` and its `exemption_holder h`.
 */
export async function lockExemptionShares(
  manager: EntityManager,
  condition: string,
  parameters: readonly unknown[],
): Promise<void> {
  await manager.query(
    `SELECT 1 FROM exemption_share s JOIN exemption_holder h ON h.id = s.holder_id
      WHERE ${condition}
      ORDER BY s.household_id, s.holder_id
        FOR UPDATE OF s`,
    [...parameters],
  );
}
