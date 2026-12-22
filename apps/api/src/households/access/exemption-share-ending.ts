import type { EntityManager } from 'typeorm';

/**
 * The shares of tax exemption holders (`exemption_share`; ADR 0011, exception) end with a membership,
 * a household or a holder. A holder is deleted under the lock of its own household only, so it can
 * meet the end of a membership in the household it is shared into. Whatever deletes several shares
 * therefore locks them first, by household and then holder; two such transactions then never wait
 * for each other in a circle.
 */
const IN_ORDER = 'ORDER BY s.household_id, s.holder_id FOR UPDATE OF s';

/** Before a household is deleted, which takes the shares into it with it. */
export async function lockSharesInto(manager: EntityManager, householdId: string): Promise<void> {
  await manager.query(`SELECT 1 FROM exemption_share s WHERE s.household_id = $1 ${IN_ORDER}`, [
    householdId,
  ]);
}

/** Before holders are deleted, which takes their shares with them. */
export async function lockSharesOf(
  manager: EntityManager,
  holderIds: readonly string[],
): Promise<void> {
  await manager.query(
    `SELECT 1 FROM exemption_share s WHERE s.holder_id = ANY($1::uuid[]) ${IN_ORDER}`,
    [holderIds],
  );
}

/**
 * Ends the shares of a member into the household they leave: those of the holders in their own
 * private household. Not by `shared_by`, which only says who did it and can be empty. The caller
 * holds the lock of the household, so no share can be added meanwhile. Returns the holders whose
 * share ended.
 */
export async function endSharesOfMember(
  manager: EntityManager,
  householdId: string,
  memberId: string,
): Promise<string[]> {
  const shares = (await manager.query(
    `SELECT s.holder_id
       FROM exemption_share s
       JOIN exemption_holder o ON o.id = s.holder_id
       JOIN household h ON h.id = o.household_id AND h.is_private
       JOIN household_member m ON m.household_id = h.id AND m.user_id = $2
      WHERE s.household_id = $1 ${IN_ORDER}`,
    [householdId, memberId],
  )) as { holder_id: string }[];
  const holderIds = shares.map((share) => share.holder_id);
  await manager.query(
    'DELETE FROM exemption_share WHERE household_id = $1 AND holder_id = ANY($2::uuid[])',
    [householdId, holderIds],
  );
  return holderIds;
}
