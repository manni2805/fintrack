import {
  ACCOUNT_NAME_MAX_LENGTH,
  ACCOUNT_TYPES,
  type AccountInfo,
  type AccountType,
  BANKS,
  BANK_NAME_MAX_LENGTH,
  type BankKey,
  MAX_BALANCE_CENTS,
  MIN_BALANCE_CENTS,
} from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';

const BANK_KEYS = BANKS.map((bank) => bank.key);

export class AccountDto implements AccountInfo {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  householdId!: string;

  @ApiProperty({ maxLength: ACCOUNT_NAME_MAX_LENGTH })
  name!: string;

  @ApiProperty({ enum: ACCOUNT_TYPES })
  type!: AccountType;

  @ApiProperty({
    type: String,
    enum: BANK_KEYS,
    nullable: true,
    description: 'A bank of the catalogue; never set together with `bankName`.',
  })
  bankKey!: BankKey | null;

  @ApiProperty({ type: String, nullable: true, maxLength: BANK_NAME_MAX_LENGTH })
  bankName!: string | null;

  @ApiProperty({ type: 'integer', minimum: MIN_BALANCE_CENTS, maximum: MAX_BALANCE_CENTS })
  balanceCents!: number;

  @ApiProperty({ format: 'date-time', description: 'When a user last set the balance.' })
  balanceUpdatedAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'The last “Ignore” of “Check balance” since the balance was set.',
  })
  attentionIgnoredAt!: string | null;

  @ApiProperty({
    description: 'The signed-in user owns the account. Who else does is never in the response.',
  })
  ownedByMe!: boolean;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}
