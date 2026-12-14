import {
  ACCOUNT_NAME_TAKEN,
  type AccountCreateRequest,
  BANK_KEY_AND_NAME,
  ErrorCode,
} from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { assertClientId } from '../common/client-id.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { violatedUniqueConstraint } from '../database/unique-violation.js';
import { HouseholdAccess, type HouseholdContext } from '../households/access/household-access.js';
import { ApiException } from '../http/api-exception.js';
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

const fieldError = (field: string, code: string) =>
  new ApiException(400, ErrorCode.VALIDATION_FAILED, {}, { [field]: { code, params: {} } });

function assertOneBank({ bankKey, bankName }: Pick<Account, 'bankKey' | 'bankName'>): void {
  if (bankKey !== null && bankName !== null) throw fieldError('bankName', BANK_KEY_AND_NAME);
}

/**
 * What a write that broke a unique rule means. The household lock makes writes in one household
 * wait for each other; the index decides about names, so there is no second rule for "equal".
 */
function accountWriteError(error: unknown): unknown {
  switch (violatedUniqueConstraint(error)) {
    case 'uq_account_household_id_lower_name':
      return fieldError('name', ACCOUNT_NAME_TAKEN);
    default:
      return error;
  }
}

/**
 * The accounts of a household (S06, S07, B09, B10). The guards have resolved the membership; every
 * write checks it again under the lock of the household row (ADR 0011). Changes are not in the
 * audit log, which is for security events.
 */
@Injectable()
export class AccountsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: HouseholdAccess,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** All accounts in the order they were created, so a row stays where it is. */
  async list({ householdId, userId }: HouseholdContext): Promise<AccountDto[]> {
    const accounts = await this.dataSource.manager.find(Account, {
      where: { householdId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return accounts.map((account) => accountDto(account, userId));
  }

  /**
   * Creates an account that belongs to the user (B09).
   */
  async create(
    { householdId, userId }: HouseholdContext,
    request: AccountCreateRequest,
  ): Promise<AccountDto> {
    assertClientId(request.id, this.clock.now());
    const values = {
      name: request.name,
      type: request.type,
      bankKey: request.bankKey ?? null,
      bankName: request.bankName ?? null,
      balanceCents: request.balanceCents ?? 0,
    };
    assertOneBank(values);
    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.access.require(userId, householdId, 'accounts.create', manager, { lock: true });
        const now = this.clock.now();
        const account: Account = {
          ...values,
          id: request.id.toLowerCase(),
          householdId,
          ownerId: userId,
          balanceUpdatedAt: now,
          attentionIgnoredAt: null,
          createdBy: userId,
          createdAt: now,
        };
        await manager.insert(Account, account);
        return accountDto(account, userId);
      });
    } catch (error) {
      throw accountWriteError(error);
    }
  }
}
