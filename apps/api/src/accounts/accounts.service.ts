import {
  ACCOUNTS_PER_HOUSEHOLD,
  ACCOUNT_NAME_TAKEN,
  type AccountCreateRequest,
  type AccountUpdateRequest,
  BANK_KEY_AND_NAME,
  ErrorCode,
  type HouseholdAction,
  isBalanceCheckIgnored,
} from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { assertClientId } from '../common/client-id.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { violatedUniqueConstraint } from '../database/unique-violation.js';
import { Goal } from '../goals/goal.entity.js';
import {
  HouseholdAccess,
  type HouseholdContext,
  householdNotFound,
} from '../households/access/household-access.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RecordAccess, type RecordContext } from '../households/access/record-access.js';
import { ApiException, fieldError } from '../http/api-exception.js';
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

const idConflict = () => new ApiException(409, ErrorCode.ID_CONFLICT);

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
    // The id exists in another household; inside this one the service has looked already.
    case 'pk_account':
      return idConflict();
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
    private readonly records: RecordAccess,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly notifications: NotificationsService,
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
   * Creates an account that belongs to the user (B09). A repeated request finds its account and
   * creates nothing (`created: false`); any other use of a known id is refused (ADR 0017).
   */
  async create(
    { householdId, userId }: HouseholdContext,
    request: AccountCreateRequest,
  ): Promise<{ account: AccountDto; created: boolean }> {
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
        const stored = await manager.findOneBy(Account, { householdId, id: request.id });
        if (stored !== null) {
          const fields = Object.keys(values) as (keyof typeof values)[];
          const repeated =
            stored.createdBy === userId && fields.every((field) => stored[field] === values[field]);
          if (!repeated) throw idConflict();
          return { account: accountDto(stored, userId), created: false };
        }
        if ((await manager.countBy(Account, { householdId })) >= ACCOUNTS_PER_HOUSEHOLD) {
          throw new ApiException(409, ErrorCode.ACCOUNT_LIMIT_REACHED, {
            limit: ACCOUNTS_PER_HOUSEHOLD,
          });
        }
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
        return { account: accountDto(account, userId), created: true };
      });
    } catch (error) {
      throw accountWriteError(error);
    }
  }

  /** One account; 404 if it was deleted since the guard found it. */
  async read({ householdId, recordId, userId }: RecordContext): Promise<AccountDto> {
    const account = await this.dataSource.manager.findOneBy(Account, { householdId, id: recordId });
    if (account === null) throw householdNotFound();
    return accountDto(account, userId);
  }

  /** Edits the account itself (B09); neither the balance nor one of its times changes. */
  update(record: RecordContext, request: AccountUpdateRequest): Promise<AccountDto> {
    return this.change(record, 'accounts.update', (account) => {
      const { name = account.name, type = account.type } = request;
      const { bankKey = account.bankKey, bankName = account.bankName } = request;
      assertOneBank({ bankKey, bankName });
      return { name, type, bankKey, bankName };
    });
  }

  /**
   * Sets the balance (B10). The time changes even if the amount does not, because the user has
   * checked it, and an earlier "Ignore" no longer counts.
   */
  setBalance(record: RecordContext, balanceCents: number): Promise<AccountDto> {
    return this.change(record, 'balances.set', () => ({
      balanceCents,
      balanceUpdatedAt: this.clock.now(),
      attentionIgnoredAt: null,
    }));
  }

  /**
   * "Ignore" on "Check balance" (S07): no reminder for 30 days. Repeating it does not extend the
   * time, so a request that is sent twice has the effect of one.
   */
  ignoreAttention(record: RecordContext): Promise<AccountDto> {
    return this.change(record, 'balances.set', ({ attentionIgnoredAt }) => {
      const now = this.clock.now();
      const ignored = { attentionIgnoredAt: attentionIgnoredAt?.toISOString() ?? null };
      return isBalanceCheckIgnored(ignored, now) ? {} : { attentionIgnoredAt: now };
    });
  }

  /**
   * Deletes the account for good (B09); it has no trash. Not while savings goals use it: creating and
   * moving a goal take the same lock, so none can appear between the check and the deletion.
   */
  async delete(record: RecordContext): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.records.requireLocked(record, 'accounts.update', manager);
      const { householdId, recordId: id } = record;
      if (await manager.existsBy(Goal, { householdId, accountId: id })) {
        throw new ApiException(409, ErrorCode.ACCOUNT_HAS_GOALS);
      }
      await this.notifications.forget(manager, householdId, { accountId: id });
      await manager.delete(Account, { householdId, id });
    });
  }

  /**
   * Changes one account: under the lock of its household, after the membership and the account were
   * read again. `change` gets the account as it is now and returns the values to write, if any.
   */
  private async change(
    record: RecordContext,
    action: HouseholdAction,
    change: (account: Account) => Partial<Account>,
  ): Promise<AccountDto> {
    const key = { householdId: record.householdId, id: record.recordId };
    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.records.requireLocked(record, action, manager);
        const account = await manager.findOneByOrFail(Account, key);
        const values = change(account);
        if (Object.keys(values).length > 0) await manager.update(Account, key, values);
        return accountDto({ ...account, ...values }, record.userId);
      });
    } catch (error) {
      throw accountWriteError(error);
    }
  }
}
