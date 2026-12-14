import {
  ACCOUNT_NAME_MAX_LENGTH,
  ACCOUNT_TYPES,
  type AccountBalanceRequest,
  type AccountCreateRequest,
  type AccountInfo,
  type AccountType,
  type AccountUpdateRequest,
  BANKS,
  BANK_NAME_MAX_LENGTH,
  type BankKey,
  MAX_BALANCE_CENTS,
  MIN_BALANCE_CENTS,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional, PartialType, PickType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { IfPresent, MaxCodePoints, trimmed } from '../../http/dto-fields.js';

const BANK_KEYS = BANKS.map((bank) => bank.key);

/** No control characters: PostgreSQL refuses NUL in a text, and a name is one line. */
const ONE_LINE = /^\P{Cc}*$/u;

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

export class AccountCreateRequestDto implements AccountCreateRequest {
  @ApiProperty({
    format: 'uuid',
    description:
      'A UUID v7 created on the device, its time at most 24 hours away from the time of the server (field error CLIENT_ID_OUT_OF_WINDOW).',
  })
  @IsUUID('7')
  id!: string;

  @ApiProperty({
    minLength: 1,
    maxLength: ACCOUNT_NAME_MAX_LENGTH,
    description:
      'Stored trimmed; unique in the household without regard to case (field error ACCOUNT_NAME_TAKEN).',
  })
  @Transform(trimmed)
  @IsString()
  @IsNotEmpty()
  @MaxCodePoints(ACCOUNT_NAME_MAX_LENGTH)
  @Matches(ONE_LINE)
  name!: string;

  @ApiProperty({ enum: ACCOUNT_TYPES })
  @IsIn(ACCOUNT_TYPES)
  type!: AccountType;

  @ApiPropertyOptional({
    type: String,
    enum: BANK_KEYS,
    nullable: true,
    description: 'Not together with `bankName` (field error BANK_KEY_AND_NAME).',
  })
  @IsOptional()
  @IsIn(BANK_KEYS)
  bankKey?: BankKey | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    minLength: 1,
    maxLength: BANK_NAME_MAX_LENGTH,
    description: 'A bank that is not in the catalogue, stored trimmed.',
  })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @IsNotEmpty()
  @MaxCodePoints(BANK_NAME_MAX_LENGTH)
  @Matches(ONE_LINE)
  bankName?: string | null;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: MIN_BALANCE_CENTS,
    maximum: MAX_BALANCE_CENTS,
    default: 0,
  })
  @IfPresent()
  @IsInt()
  @Min(MIN_BALANCE_CENTS)
  @Max(MAX_BALANCE_CENTS)
  balanceCents?: number;
}

/**
 * `PATCH /api/accounts/:id`: only the fields to change, with the same rules as for a new account. A
 * name or type of `null` is refused; a bank of `null` removes the bank.
 */
export class AccountUpdateRequestDto
  extends PartialType(
    PickType(AccountCreateRequestDto, ['name', 'type', 'bankKey', 'bankName'] as const),
    { skipNullProperties: false },
  )
  implements AccountUpdateRequest {}

export class AccountBalanceRequestDto implements AccountBalanceRequest {
  @ApiProperty({
    type: 'integer',
    minimum: MIN_BALANCE_CENTS,
    maximum: MAX_BALANCE_CENTS,
    description: 'Integer cents; negative for an overdrawn account.',
  })
  @IsInt()
  @Min(MIN_BALANCE_CENTS)
  @Max(MAX_BALANCE_CENTS)
  balanceCents!: number;
}
