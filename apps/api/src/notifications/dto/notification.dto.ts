import {
  HOUSEHOLD_ACTIVITY_CHANGES,
  type HouseholdActivityChange,
  type HouseholdRole,
  NOTIFICATION_KINDS,
  type NotificationInfo,
  type NotificationKind,
  type NotificationListResponse,
  type NotificationParams,
  type NotificationTarget,
  type NotificationUpdateRequest,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Equals } from 'class-validator';

/** The values a text is rendered with; which kind has which is in the API reference. */
export class NotificationParamsDto implements NotificationParams {
  @ApiPropertyOptional({ description: 'As it was when the notification was made.' })
  goalName?: string;

  @ApiPropertyOptional({ description: 'As it was when the notification was made.' })
  accountName?: string;

  @ApiPropertyOptional({ type: 'integer', description: 'The deposit, or the target of a goal.' })
  amountCents?: number;

  @ApiPropertyOptional({ type: 'integer', description: 'goalDue: target minus saved.' })
  missingCents?: number;

  @ApiPropertyOptional({ format: 'date' })
  date?: string;

  @ApiPropertyOptional({
    type: 'integer',
    description: 'rateExecuted: the deposits one run booked, only when more than one.',
  })
  count?: number;

  @ApiPropertyOptional({
    type: 'integer',
    description: 'rateExecuted: the sum of those deposits, only when more than one.',
  })
  totalCents?: number;

  @ApiPropertyOptional({
    enum: HOUSEHOLD_ACTIVITY_CHANGES,
    description: 'householdActivity: what happened to the member.',
  })
  change?: HouseholdActivityChange;

  @ApiPropertyOptional({
    description:
      'householdActivity: the display name of the member when it happened; missing once their account is deleted.',
  })
  memberName?: string;

  @ApiPropertyOptional({
    enum: ['admin', 'member'],
    description: 'householdActivity: the new role.',
  })
  role?: HouseholdRole;

  @ApiPropertyOptional({ description: 'householdActivity: the new value of “Can edit”.' })
  canEdit?: boolean;
}

export class NotificationTargetDto implements NotificationTarget {
  @ApiPropertyOptional({ format: 'uuid' })
  goalId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  accountId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'householdActivity: the member it is about, on the household page; missing once their account is deleted.',
  })
  memberId?: string;
}

export class NotificationDto implements NotificationInfo {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid', description: 'The household the target is in.' })
  householdId!: string;

  @ApiProperty({ enum: NOTIFICATION_KINDS })
  kind!: NotificationKind;

  @ApiProperty({ type: NotificationParamsDto })
  params!: NotificationParamsDto;

  @ApiProperty({ type: NotificationTargetDto })
  target!: NotificationTargetDto;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  readAt!: string | null;
}

export class NotificationListResponseDto implements NotificationListResponse {
  @ApiProperty({ type: [NotificationDto], description: 'Newest first; at most 80.' })
  items!: NotificationDto[];

  @ApiProperty({ type: 'integer', minimum: 0 })
  unreadCount!: number;
}

export class NotificationUpdateRequestDto implements NotificationUpdateRequest {
  @ApiProperty({ enum: [true], description: 'Marking as read is the only change.' })
  @Equals(true)
  read!: true;
}
