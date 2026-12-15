import {
  BOOKING_FILTER_MAX_VALUES,
  BOOKING_NOTE_MAX_LENGTH,
  BOOKING_SOURCES,
  BOOKING_TYPES,
  type BookingInfo,
  type BookingPage,
  type BookingSource,
  type BookingType,
  MAX_BOOKING_CENTS,
  MAX_CALENDAR_DATE,
  MIN_BOOKING_CENTS,
  MIN_CALENDAR_DATE,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsIn, IsInt, IsUUID, Max, Min } from 'class-validator';
import { IfPresent, MAX_PAGE } from '../../http/dto-fields.js';

export class BookingDto implements BookingInfo {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  householdId!: string;

  @ApiProperty({ format: 'uuid' })
  goalId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description:
      'The cycle of the goal it belongs to; only the current one counts for `savedCents`.',
  })
  cycleNo!: number;

  @ApiProperty({ enum: BOOKING_TYPES, description: '`in` a deposit, `out` a withdrawal.' })
  type!: BookingType;

  @ApiProperty({ type: 'integer', minimum: MIN_BOOKING_CENTS, maximum: MAX_BOOKING_CENTS })
  amountCents!: number;

  @ApiProperty({ format: 'date' })
  bookingDate!: string;

  @ApiProperty({ type: String, nullable: true, maxLength: BOOKING_NOTE_MAX_LENGTH })
  note!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Who made the booking; `null` once they deleted their account (“Deleted user”).',
  })
  createdByName!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'The last change of a value; `null` if there was none.',
  })
  editedAt!: string | null;

  @ApiProperty({
    enum: BOOKING_SOURCES,
    description: '`rate` if a savings rate made it; it stays so after any edit, move or delete.',
  })
  source!: BookingSource;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The savings rate that made it; `null` when made by hand, once the rate is deleted, or for a member who cannot see the rates.',
  })
  rateId!: string | null;
}

export class BookingPageDto implements BookingPage {
  @ApiProperty({ type: [BookingDto] })
  items!: BookingDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  pageSize!: number;
}

/** For `@Transform()`: a query parameter that may be repeated, always as a list. */
const list = ({ value }: { value: unknown }) => (value === undefined ? value : [value].flat());
/** The same with numbers; anything that is not one is left for the validators to refuse. */
const numbers = ({ value }: { value: unknown }) =>
  value === undefined
    ? value
    : [value]
        .flat()
        .map((item) => (typeof item === 'string' && /^[0-9]+$/.test(item) ? Number(item) : item));

const repeatable = (what: string) =>
  `May be repeated, at most ${BOOKING_FILTER_MAX_VALUES} times; a booking matches one of the values${what}.`;

export class BookingListQueryDto {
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
    type: [Number],
    description: `The year of the booking date. ${repeatable('')}`,
  })
  @IfPresent()
  @Transform(numbers)
  @ArrayMaxSize(BOOKING_FILTER_MAX_VALUES)
  @IsInt({ each: true })
  @Min(Number(MIN_CALENDAR_DATE.slice(0, 4)), { each: true })
  @Max(Number(MAX_CALENDAR_DATE.slice(0, 4)), { each: true })
  year?: number[];

  @ApiPropertyOptional({
    type: [Number],
    description: `The month of the booking date, 1 to 12, in any year. ${repeatable('')}`,
  })
  @IfPresent()
  @Transform(numbers)
  @ArrayMaxSize(BOOKING_FILTER_MAX_VALUES)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(12, { each: true })
  month?: number[];

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: `The account of the goal. ${repeatable('')} An account that does not exist, is in another household or that the user cannot see answers 404.`,
  })
  @IfPresent()
  @Transform(list)
  @ArrayMaxSize(BOOKING_FILTER_MAX_VALUES)
  @IsUUID(undefined, { each: true })
  accountId?: string[];

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: `${repeatable('')} A goal that does not exist or is in another household answers 404.`,
  })
  @IfPresent()
  @Transform(list)
  @ArrayMaxSize(BOOKING_FILTER_MAX_VALUES)
  @IsUUID(undefined, { each: true })
  goalId?: string[];

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: `The savings rate that made the booking. ${repeatable('')} A rate that does not exist, is in another household or that the user cannot see answers 404.`,
  })
  @IfPresent()
  @Transform(list)
  @ArrayMaxSize(BOOKING_FILTER_MAX_VALUES)
  @IsUUID(undefined, { each: true })
  rateId?: string[];

  @ApiPropertyOptional({ enum: BOOKING_TYPES })
  @IfPresent()
  @IsIn(BOOKING_TYPES)
  type?: BookingType;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    description:
      'Only together with exactly one `goalId` (field error `CYCLE_NEEDS_GOAL` otherwise). The current cycle or a completed one.',
  })
  @IfPresent()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  cycleNo?: number;
}
