import {
  BANKS,
  BANK_NAME_MAX_LENGTH,
  type BankKey,
  EXEMPTION_ASSESSMENTS,
  EXEMPTION_FIRST_TAX_YEAR,
  type ExemptionAllowanceInfo,
  type ExemptionAssessment,
  type ExemptionBanksResponse,
  type ExemptionHolderInfo,
  type ExemptionHolderPerson,
  type ExemptionOrderCreateRequest,
  type ExemptionOrderInfo,
  type ExemptionOrderUpdateRequest,
  type ExemptionShareInfo,
  type ExemptionYearCreateRequest,
  type ExemptionYearDetail,
  type ExemptionYearInfo,
  type ExemptionYearUpdateRequest,
  PERSON_NAME_MAX_LENGTH,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional, PartialType, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { IfPresent, MaxCodePoints, OneLine, trimmed } from '../../http/dto-fields.js';

const BANK_KEYS = BANKS.map((bank) => bank.key);

/** The largest amount the database takes; the allowance limits an order long before. */
export const MAX_ORDER_CENTS = 99_999_999_999;

/** The last tax year a year can ever have (the database refuses later ones). */
export const LAST_TAX_YEAR = 2199;

export class ExemptionAllowanceDto implements ExemptionAllowanceInfo {
  @ApiProperty({ type: 'integer', description: 'Applies from this tax year until a later row.' })
  taxYear!: number;

  @ApiProperty({ type: 'integer' })
  singleCents!: number;

  @ApiProperty({ type: 'integer' })
  jointCents!: number;
}

export class ExemptionHolderPersonDto implements ExemptionHolderPerson {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ maxLength: PERSON_NAME_MAX_LENGTH })
  name!: string;
}

export class ExemptionBanksResponseDto implements ExemptionBanksResponse {
  @ApiProperty({
    type: [String],
    enum: BANK_KEYS,
    description:
      'The banks of the accounts the user may see in any of their households (as in the accounts list), each once, by key. Only keys: no accounts, names, amounts or households.',
  })
  bankKeys!: BankKey[];
}

export class ExemptionHolderDto implements ExemptionHolderInfo {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  householdId!: string;

  @ApiProperty({ enum: EXEMPTION_ASSESSMENTS })
  assessment!: ExemptionAssessment;

  @ApiProperty({
    type: [ExemptionHolderPersonDto],
    description: 'One person, or two for a couple.',
  })
  persons!: ExemptionHolderPersonDto[];

  @ApiPropertyOptional({
    description:
      'Who shares the holder: the name of the managing user, only for the other members of a household it is shared into (“Shared by …”). Missing for the managing user.',
  })
  sharedByName?: string;
}

export class ExemptionShareDto implements ExemptionShareInfo {
  @ApiProperty({
    format: 'uuid',
    description:
      'A shared household of the user; its name and switch are in `GET /api/households`.',
  })
  householdId!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class ExemptionOrderDto implements ExemptionOrderInfo {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  householdId!: string;

  @ApiProperty({ format: 'uuid' })
  exemptionYearId!: string;

  @ApiProperty({
    type: String,
    enum: BANK_KEYS,
    nullable: true,
    description: 'Exactly one of `bankKey` and `bankName` is set.',
  })
  bankKey!: BankKey | null;

  @ApiProperty({ type: String, nullable: true, maxLength: BANK_NAME_MAX_LENGTH })
  bankName!: string | null;

  @ApiProperty({ type: 'integer', minimum: 1 })
  amountCents!: number;

  @ApiProperty({
    type: 'integer',
    description: 'The sum of the active usages; never more than `amountCents`.',
  })
  usedCents!: number;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class ExemptionYearDto implements ExemptionYearInfo {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  householdId!: string;

  @ApiProperty({ type: 'integer' })
  taxYear!: number;

  @ApiProperty({ type: ExemptionHolderDto })
  holder!: ExemptionHolderDto;

  @ApiProperty({
    type: 'integer',
    description: 'The allowance of the tax year for the holder’s assessment.',
  })
  allowanceCents!: number;

  @ApiProperty({ type: 'integer', description: 'The sum of the orders.' })
  distributedCents!: number;

  @ApiProperty({ type: 'integer', description: 'The sum of the active usages of the orders.' })
  usedCents!: number;

  @ApiProperty({ type: 'integer' })
  orderCount!: number;

  @ApiProperty({ description: 'The orders were taken over into the next tax year.' })
  rolledOver!: boolean;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class ExemptionYearDetailDto extends ExemptionYearDto implements ExemptionYearDetail {
  @ApiProperty({
    type: [ExemptionOrderDto],
    description: 'In the order they were created, each with its used sum.',
  })
  orders!: ExemptionOrderDto[];
}

export class ExemptionYearListQueryDto {
  @ApiPropertyOptional({
    type: 'integer',
    minimum: EXEMPTION_FIRST_TAX_YEAR,
    maximum: LAST_TAX_YEAR,
    description: 'Only the years of this tax year; without it every year.',
  })
  @IfPresent()
  @Type(() => Number)
  @IsInt()
  @Min(EXEMPTION_FIRST_TAX_YEAR)
  @Max(LAST_TAX_YEAR)
  taxYear?: number;
}

export class ExemptionYearCreateRequestDto implements ExemptionYearCreateRequest {
  @ApiProperty({
    format: 'uuid',
    description:
      'A UUID v7 created on the device, its time at most 24 hours away from the time of the server (field error CLIENT_ID_OUT_OF_WINDOW).',
  })
  @IsUUID('7')
  id!: string;

  @ApiProperty({
    type: 'integer',
    description:
      'From 2009 to the current year, the next year from 1 October (Europe/Berlin); otherwise 422 EXEMPTION_TAX_YEAR_OUT_OF_RANGE.',
  })
  @IsInt()
  taxYear!: number;

  @ApiProperty({
    type: [String],
    format: 'uuid',
    minItems: 1,
    maxItems: 2,
    description:
      'One person (single assessment) or two different persons (joint) of the household (field error PERSON_UNKNOWN).',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  personIds!: string[];
}

export class ExemptionYearUpdateRequestDto
  extends PickType(ExemptionYearCreateRequestDto, ['personIds'] as const)
  implements ExemptionYearUpdateRequest {}

export class ExemptionOrderCreateRequestDto implements ExemptionOrderCreateRequest {
  @ApiProperty({
    format: 'uuid',
    description:
      'A UUID v7 created on the device, its time at most 24 hours away from the time of the server (field error CLIENT_ID_OUT_OF_WINDOW).',
  })
  @IsUUID('7')
  id!: string;

  @ApiPropertyOptional({
    type: String,
    enum: BANK_KEYS,
    nullable: true,
    description:
      'A bank of the catalogue. Exactly one of `bankKey` and `bankName` (field errors `bankKey: IS_NOT_EMPTY`, `bankName: BANK_KEY_AND_NAME`).',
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
  @OneLine()
  bankName?: string | null;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description:
      'The orders of a year together at most its allowance (422 EXEMPTION_ALLOWANCE_EXCEEDED).',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_ORDER_CENTS)
  amountCents!: number;
}

/**
 * `PATCH /api/exemption-orders/:id`: only the fields to change. To switch between a bank of the
 * catalogue and an own one, send both fields, one of them `null`.
 */
export class ExemptionOrderUpdateRequestDto
  extends PartialType(
    PickType(ExemptionOrderCreateRequestDto, ['bankKey', 'bankName', 'amountCents'] as const),
    { skipNullProperties: false },
  )
  implements ExemptionOrderUpdateRequest {}
