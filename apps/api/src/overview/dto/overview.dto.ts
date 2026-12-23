import {
  ACCOUNTS_PER_HOUSEHOLD,
  GOALS_PER_HOUSEHOLD,
  GOAL_NAME_MAX_LENGTH,
  OVERVIEW_DEPOSIT_MONTHS,
  OVERVIEW_GOALS_DUE,
  OVERVIEW_RECENT_BOOKINGS,
  OVERVIEW_SAVED_MONTHS,
  type OverviewBalance,
  type OverviewBooking,
  type OverviewDepositMonth,
  type OverviewFacts,
  type OverviewGoalRates,
  type OverviewPaidIn,
  type OverviewRates,
  type OverviewResponse,
  type OverviewSaved,
  type OverviewSavedMonth,
  HOME_SECTIONS,
  type HomeSection,
} from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
import { BookingDto } from '../../bookings/dto/booking.dto.js';
import { GoalDto } from '../../goals/dto/goal.dto.js';

/** A month in an answer. */
const MONTH = { pattern: '^[0-9]{4}-[0-9]{2}$', example: '2026-12' };

export class OverviewBalanceDto implements OverviewBalance {
  @ApiProperty({ type: 'integer', description: 'Negative if the accounts are overdrawn in total.' })
  totalCents!: number;

  @ApiProperty({ type: 'integer', minimum: 0, maximum: ACCOUNTS_PER_HOUSEHOLD })
  accountCount!: number;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the oldest balance was set; `null` without accounts.',
  })
  oldestUpdatedAt!: string | null;
}

export class OverviewSavedDto implements OverviewSaved {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'The sum of `savedCents` of all savings goals: their current cycles.',
  })
  totalCents!: number;

  @ApiProperty({ type: 'integer', minimum: 0, maximum: GOALS_PER_HOUSEHOLD })
  goalCount!: number;
}

export class OverviewPaidInDto implements OverviewPaidIn {
  @ApiProperty({
    ...MONTH,
    description: 'The month of today in the time zone of the household.',
  })
  month!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'The deposits with a booking date in this month, in every cycle. Withdrawals are not taken off.',
  })
  totalCents!: number;
}

export class OverviewBookingDto extends BookingDto implements OverviewBooking {
  @ApiProperty({ maxLength: GOAL_NAME_MAX_LENGTH })
  goalName!: string;
}

export class OverviewDepositMonthDto implements OverviewDepositMonth {
  @ApiProperty({ ...MONTH, description: 'By the booking date.' })
  month!: string;

  @ApiProperty({ type: 'integer', minimum: 0, description: 'The deposits, in every cycle.' })
  depositCents!: number;

  @ApiProperty({ type: 'integer', minimum: 0, description: 'The withdrawals, in every cycle.' })
  withdrawalCents!: number;
}

export class OverviewSavedMonthDto implements OverviewSavedMonth {
  @ApiProperty(MONTH)
  month!: string;

  @ApiProperty({
    type: 'integer',
    description:
      'Saved in all savings goals at the end of the month by booking date; in the current month now, the same as `saved.totalCents`. Below 0 only if withdrawals are dated before their deposits.',
  })
  totalCents!: number;
}

export class OverviewGoalRatesDto implements OverviewGoalRates {
  @ApiProperty({ format: 'uuid' })
  goalId!: string;

  @ApiProperty({ maxLength: GOAL_NAME_MAX_LENGTH })
  goalName!: string;

  @ApiProperty({ type: 'integer', minimum: 0 })
  monthlyCents!: number;
}

export class OverviewRatesDto implements OverviewRates {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Rounded once from all rates, so it can differ by some cents from the sum of the goals.',
  })
  totalCents!: number;

  @ApiProperty({
    type: [OverviewGoalRatesDto],
    maxItems: GOALS_PER_HOUSEHOLD,
    description: 'Only goals with an active savings rate, in the order of the list of goals.',
  })
  goals!: OverviewGoalRatesDto[];
}

/** `null` is not shared, never switched off. */
export class OverviewFactsDto implements OverviewFacts {
  @ApiProperty({
    type: 'integer',
    nullable: true,
    minimum: 0,
    maximum: ACCOUNTS_PER_HOUSEHOLD,
    description: '`null` for a member who cannot see the accounts.',
  })
  accountCount!: number | null;

  @ApiProperty({
    type: 'integer',
    nullable: true,
    minimum: 0,
    maximum: GOALS_PER_HOUSEHOLD,
    description: '`null` for a member who cannot see the savings goals.',
  })
  goalCount!: number | null;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'Whether a savings goal has something saved in its current cycle; `null` for a member who cannot see the savings goals.',
  })
  hasSavings!: boolean | null;
}

export class OverviewResponseDto implements OverviewResponse {
  @ApiProperty({
    enum: HOME_SECTIONS,
    isArray: true,
    nullable: true,
    description:
      'The sections the member has switched on, in the order of the page. A part of one of them that is `null` is not shared; the parts of the others are `null` because they are switched off. `null` for a member who can see neither the accounts nor the savings goals.',
  })
  sections!: HomeSection[] | null;

  @ApiProperty({
    type: OverviewFactsDto,
    description: 'Always there, also when every section is switched off.',
  })
  facts!: OverviewFactsDto;

  @ApiProperty({
    type: OverviewBalanceDto,
    nullable: true,
    description: 'The total balance; `null` for a member who cannot see the accounts.',
  })
  balance!: OverviewBalanceDto | null;

  @ApiProperty({
    type: OverviewSavedDto,
    nullable: true,
    description: '`null` for a member who cannot see the savings goals.',
  })
  saved!: OverviewSavedDto | null;

  @ApiProperty({
    type: OverviewPaidInDto,
    nullable: true,
    description: '`null` for a member who cannot see the savings goals.',
  })
  paidIn!: OverviewPaidInDto | null;

  @ApiProperty({
    type: [GoalDto],
    nullable: true,
    maxItems: OVERVIEW_GOALS_DUE,
    description:
      'The savings goals with the earliest due dates, in the order of the list of goals; overdue and reached ones too. `null` for a member who cannot see the savings goals.',
  })
  goalsDue!: GoalDto[] | null;

  @ApiProperty({
    type: [OverviewBookingDto],
    nullable: true,
    maxItems: OVERVIEW_RECENT_BOOKINGS,
    description:
      'The newest bookings, in the order of the list of bookings. `null` for a member who cannot see the savings goals.',
  })
  recentBookings!: OverviewBookingDto[] | null;

  @ApiProperty({
    type: [OverviewDepositMonthDto],
    nullable: true,
    minItems: OVERVIEW_DEPOSIT_MONTHS,
    maxItems: OVERVIEW_DEPOSIT_MONTHS,
    description:
      'The month of today in the time zone of the household and the five before, the oldest first. `null` for a member who cannot see the savings goals.',
  })
  depositsPerMonth!: OverviewDepositMonthDto[] | null;

  @ApiProperty({
    type: [OverviewSavedMonthDto],
    nullable: true,
    minItems: OVERVIEW_SAVED_MONTHS,
    maxItems: OVERVIEW_SAVED_MONTHS,
    description:
      'The month of today in the time zone of the household and the eleven before, the oldest first. `null` for a member who cannot see the savings goals.',
  })
  savedOverTime!: OverviewSavedMonthDto[] | null;

  @ApiProperty({
    type: OverviewRatesDto,
    nullable: true,
    description:
      'What the active savings rates put aside in an average month: a year has 52 weeks or 365 days, a month is a twelfth of it. `null` for a member who cannot see the savings goals and their rates.',
  })
  ratesPerMonth!: OverviewRatesDto | null;
}
