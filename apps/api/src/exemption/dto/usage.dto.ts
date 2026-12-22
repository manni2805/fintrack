import {
  EXEMPTION_USAGE_FILTER_MAX_VALUES,
  EXEMPTION_USAGE_NOTE_MAX_LENGTH,
  type ExemptionUsageCreateRequest,
  type ExemptionUsageInfo,
  type ExemptionUsagePage,
  type ExemptionUsageUpdateRequest,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { noteText } from '../../bookings/dto/booking-write.dto.js';
import {
  CalendarDate,
  IfPresent,
  MAX_PAGE,
  MaxCodePoints,
  OneLine,
} from '../../http/dto-fields.js';
import { MAX_ORDER_CENTS } from './exemption.dto.js';

export class ExemptionUsageDto implements ExemptionUsageInfo {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  householdId!: string;

  @ApiProperty({ format: 'uuid' })
  orderId!: string;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: MAX_ORDER_CENTS })
  amountCents!: number;

  @ApiProperty({ format: 'date', description: 'A day in the tax year of the order’s year.' })
  usageDate!: string;

  @ApiProperty({ type: String, nullable: true, maxLength: EXEMPTION_USAGE_NOTE_MAX_LENGTH })
  note!: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The account the money came to; `null` once that account is deleted, and always for somebody who reads the usage through a shared household.',
  })
  accountId!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class ExemptionUsagePageDto implements ExemptionUsagePage {
  @ApiProperty({ type: [ExemptionUsageDto] })
  items!: ExemptionUsageDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  pageSize!: number;

  @ApiProperty({
    type: 'integer',
    description: 'The sum of every usage the filter matches, of all pages.',
  })
  sumCents!: number;
}

/** For `@Transform()`: a query parameter that may be repeated, always as a list. */
const list = ({ value }: { value: unknown }) => (value === undefined ? value : [value].flat());

const repeatable = `May be repeated, at most ${EXEMPTION_USAGE_FILTER_MAX_VALUES} times; a usage matches one of the values.`;

export class ExemptionUsageListQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: MAX_PAGE, default: 1 })
  @IfPresent()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 10 })
  @IfPresent()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: `An order of the year. ${repeatable} An order of another year or household answers 404.`,
  })
  @IfPresent()
  @Transform(list)
  @ArrayMaxSize(EXEMPTION_USAGE_FILTER_MAX_VALUES)
  @IsUUID(undefined, { each: true })
  orderId?: string[];

  @ApiPropertyOptional({
    type: [String],
    pattern: '^[0-9]{4}-(0[1-9]|1[0-2])$',
    description: `The month of the usage day, \`YYYY-MM\`. ${repeatable}`,
  })
  @IfPresent()
  @Transform(list)
  @ArrayMaxSize(EXEMPTION_USAGE_FILTER_MAX_VALUES)
  @IsString({ each: true })
  @Matches(/^[0-9]{4}-(0[1-9]|1[0-2])$/, { each: true })
  month?: string[];
}

const NOTE_DESCRIPTION = `Up to ${EXEMPTION_USAGE_NOTE_MAX_LENGTH} characters on one line, without control characters. Stored trimmed; empty is \`null\`.`;

export class ExemptionUsageCreateRequestDto implements ExemptionUsageCreateRequest {
  @ApiProperty({
    format: 'uuid',
    description:
      'A UUID v7 created on the device, its time at most 24 hours away from the time of the server (field error CLIENT_ID_OUT_OF_WINDOW).',
  })
  @IsUUID('7')
  id!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: MAX_ORDER_CENTS,
    description:
      'The usages of the order together at most its amount (422 EXEMPTION_ORDER_EXCEEDED).',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_ORDER_CENTS)
  amountCents!: number;

  @ApiProperty({
    format: 'date',
    description:
      'A day in the tax year of the order’s year (field error USAGE_DATE_OUTSIDE_TAX_YEAR with `taxYear`), not after today in Europe/Berlin (DATE_IN_FUTURE).',
  })
  @CalendarDate()
  usageDate!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: EXEMPTION_USAGE_NOTE_MAX_LENGTH,
    description: NOTE_DESCRIPTION,
  })
  @Transform(noteText)
  @IsOptional()
  @IsString()
  @MaxCodePoints(EXEMPTION_USAGE_NOTE_MAX_LENGTH)
  @OneLine()
  note?: string | null;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The account the money came to, an account of the same household (field error ACCOUNT_UNKNOWN).',
  })
  @IsOptional()
  @IsUUID()
  accountId?: string | null;
}

/** `PATCH /api/exemption-usages/:id`: only the fields to change; `null` removes note or account. */
export class ExemptionUsageUpdateRequestDto implements ExemptionUsageUpdateRequest {
  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: MAX_ORDER_CENTS })
  @IfPresent()
  @IsInt()
  @Min(1)
  @Max(MAX_ORDER_CENTS)
  amountCents?: number;

  @ApiPropertyOptional({
    format: 'date',
    description: 'As for creating (USAGE_DATE_OUTSIDE_TAX_YEAR, DATE_IN_FUTURE).',
  })
  @IfPresent()
  @CalendarDate()
  usageDate?: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: EXEMPTION_USAGE_NOTE_MAX_LENGTH,
    description: `${NOTE_DESCRIPTION} \`null\` removes it.`,
  })
  @Transform(noteText)
  @IsOptional()
  @IsString()
  @MaxCodePoints(EXEMPTION_USAGE_NOTE_MAX_LENGTH)
  @OneLine()
  note?: string | null;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'An account of the same household (ACCOUNT_UNKNOWN); `null` removes it.',
  })
  @IsOptional()
  @IsUUID()
  accountId?: string | null;
}
