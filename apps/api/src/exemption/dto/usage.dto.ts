import {
  EXEMPTION_USAGE_NOTE_MAX_LENGTH,
  type ExemptionUsageCreateRequest,
  type ExemptionUsageInfo,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { noteText } from '../../bookings/dto/booking-write.dto.js';
import { CalendarDate, MaxCodePoints, OneLine } from '../../http/dto-fields.js';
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
    description: 'The account the money came to; `null` once that account is deleted.',
  })
  accountId!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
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
