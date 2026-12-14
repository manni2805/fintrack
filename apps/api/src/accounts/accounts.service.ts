import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { HouseholdContext } from '../households/access/household-access.js';
import { Account } from './account.entity.js';
import type { AccountDto } from './dto/account.dto.js';

/** The response for one user: it says whether they own the account, not who does. */
const accountDto = (account: Account, userId: string): AccountDto => ({
  id: account.id,
  householdId: account.householdId,
  name: account.name,
  type: account.type,
  bankKey: account.bankKey,
  bankName: account.bankName,
  balanceCents: account.balanceCents,
  balanceUpdatedAt: account.balanceUpdatedAt.toISOString(),
  attentionIgnoredAt: account.attentionIgnoredAt?.toISOString() ?? null,
  ownedByMe: account.ownerId === userId,
  createdAt: account.createdAt.toISOString(),
});

/**
 * The accounts of a household (S06, S07, B09, B10). The guard has resolved the membership.
 */
@Injectable()
export class AccountsService {
  constructor(private readonly dataSource: DataSource) {}

  /** All accounts in the order they were created, so a row stays where it is. */
  async list({ householdId, userId }: HouseholdContext): Promise<AccountDto[]> {
    const accounts = await this.dataSource.manager.find(Account, {
      where: { householdId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return accounts.map((account) => accountDto(account, userId));
  }
}
