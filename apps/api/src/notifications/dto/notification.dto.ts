import {
  ADMIN_NOTIFICATION_EVENTS,
  type AdminNotificationEvent,
  BANKS,
  type BankKey,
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

  @ApiPropertyOptional({
    type: 'integer',
    description: "exemption80: the tax year of the order's year.",
  })
  taxYear?: number;

  @ApiPropertyOptional({
    enum: BANKS.map(({ key }) => key),
    description: "exemption80: the order's bank of the catalogue; otherwise `bankName`.",
  })
  bankKey?: BankKey;

  @ApiPropertyOptional({ description: "exemption80: the order's own bank." })
  bankName?: string;

  @ApiPropertyOptional({
    type: [String],
    description:
      "exemption80: the names of the holder's one or two persons when it was made (an own person with its account's name).",
  })
  personNames?: string[];

  @ApiPropertyOptional({
    type: 'integer',
    description: 'exemption80: how much of the order was used, in whole percent rounded down.',
  })
  percent?: number;

  @ApiPropertyOptional({
    enum: ADMIN_NOTIFICATION_EVENTS,
    description:
      'admin: what the administrator of this instance did with the account of the reader.',
  })
  event?: AdminNotificationEvent;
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

  @ApiPropertyOptional({ format: 'uuid', description: 'exemption80: the order (S10).' })
  orderId?: string;
}

export class NotificationDto implements NotificationInfo {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The household the target is in; `null` exactly for the kind `admin`, which is about the account.',
  })
  householdId!: string | null;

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
