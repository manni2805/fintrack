import {
  BOOKING_NOTE_MAX_LENGTH,
  BOOKING_TYPES,
  type BookingCreateRequest,
  type BookingDeleteResponse,
  type BookingType,
  type BookingUpdateRequest,
  type BookingWriteResponse,
  type GoalEvent,
  type GoalEventType,
  MAX_BOOKING_CENTS,
  MIN_BOOKING_CENTS,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, Min } from 'class-validator';
import { GoalDto } from '../../goals/dto/goal.dto.js';
import { CalendarDate, IfPresent, MaxCodePoints } from '../../http/dto-fields.js';
import { BookingDto } from './booking.dto.js';

const GOAL_EVENT_TYPES: readonly GoalEventType[] = [
  'goalReached',
  'cycleRestarted',
  'cycleReopened',
];

/**
 * For `@Transform()`: a note is stored trimmed, with `\n` at the end of each line; a blank one is no
 * note. Anything that is not a string is left for the validators.
 */
export const noteText = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const text = value.replace(/\r\n?/g, '\n').trim();
  return text === '' ? null : text;
};

/** A text of several lines: no control character but the line break. The field error is `MATCHES`. */
const Lines = () => Matches(/^(?:\n|\P{Cc})*$/u);

const NOTE_DESCRIPTION = `Up to ${BOOKING_NOTE_MAX_LENGTH} characters over several lines; no other control characters. Stored trimmed with \`\\n\` line breaks; empty is \`null\`.`;

export class BookingCreateRequestDto implements BookingCreateRequest {
  @ApiProperty({
    format: 'uuid',
    description:
      'A UUID v7 created on the device, its time at most 24 hours away from the time of the server (field error CLIENT_ID_OUT_OF_WINDOW).',
  })
  @IsUUID('7')
  id!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'A goal of the household; any other one is the field error GOAL_UNKNOWN.',
  })
  @IsUUID()
  goalId!: string;

  @ApiProperty({ enum: BOOKING_TYPES, description: '`in` a deposit, `out` a withdrawal.' })
  @IsIn(BOOKING_TYPES)
  type!: BookingType;

  @ApiProperty({ type: 'integer', minimum: MIN_BOOKING_CENTS, maximum: MAX_BOOKING_CENTS })
  @IsInt()
  @Min(MIN_BOOKING_CENTS)
  @Max(MAX_BOOKING_CENTS)
  amountCents!: number;

  @ApiProperty({
    format: 'date',
    description:
      'From 2000-01-01 up to tomorrow in UTC, which is today somewhere (field error DATE_IN_FUTURE).',
  })
  @CalendarDate()
  bookingDate!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: BOOKING_NOTE_MAX_LENGTH,
    description: NOTE_DESCRIPTION,
  })
  @Transform(noteText)
  @IsOptional()
  @IsString()
  @MaxCodePoints(BOOKING_NOTE_MAX_LENGTH)
  @Lines()
  note?: string | null;
}

export class GoalEventDto implements GoalEvent {
  @ApiProperty({
    enum: GOAL_EVENT_TYPES,
    description:
      '`goalReached`: the write took the saved amount from below the target to it or above. `cycleRestarted`: a payout completed the cycle; `cycleNo` is the new one. `cycleReopened`: deleting the payout opened the cycle `cycleNo` again.',
  })
  type!: GoalEventType;

  @ApiProperty({ format: 'uuid' })
  goalId!: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  cycleNo!: number;
}

export class BookingDeleteResponseDto implements BookingDeleteResponse {
  @ApiProperty({
    type: [GoalDto],
    description:
      'The goals that the write changed, as they are now; the goal of the booking first.',
  })
  goals!: GoalDto[];

  @ApiProperty({ type: [GoalEventDto] })
  events!: GoalEventDto[];
}

export class BookingWriteResponseDto
  extends BookingDeleteResponseDto
  implements BookingWriteResponse
{
  @ApiProperty({ type: BookingDto })
  booking!: BookingDto;
}

export class BookingUpdateRequestDto implements BookingUpdateRequest {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Moves the booking into the current cycle of another goal of the household (field error GOAL_UNKNOWN). The rules of the saved amount hold for both goals; those of the goal it leaves are field errors of `goalId`.',
  })
  @IfPresent()
  @IsUUID()
  goalId?: string;

  @ApiPropertyOptional({ enum: BOOKING_TYPES })
  @IfPresent()
  @IsIn(BOOKING_TYPES)
  type?: BookingType;

  @ApiPropertyOptional({ type: 'integer', minimum: MIN_BOOKING_CENTS, maximum: MAX_BOOKING_CENTS })
  @IfPresent()
  @IsInt()
  @Min(MIN_BOOKING_CENTS)
  @Max(MAX_BOOKING_CENTS)
  amountCents?: number;

  @ApiPropertyOptional({
    format: 'date',
    description: 'Up to tomorrow in UTC (field error DATE_IN_FUTURE).',
  })
  @IfPresent()
  @CalendarDate()
  bookingDate?: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: BOOKING_NOTE_MAX_LENGTH,
    description: `${NOTE_DESCRIPTION} \`null\` removes it.`,
  })
  @Transform(noteText)
  @IsOptional()
  @IsString()
  @MaxCodePoints(BOOKING_NOTE_MAX_LENGTH)
  @Lines()
  note?: string | null;
}
