import {
  LOCK_SCREEN_MODES,
  type LeadSetting,
  type LockScreenMode,
  NOTIFICATION_LEADS,
  type NotificationLead,
  type NotificationPreferences,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsObject, ValidateNested } from 'class-validator';
import { IfPresent } from '../../http/dto-fields.js';

export class LeadSettingDto implements LeadSetting {
  @ApiProperty()
  @IsBoolean()
  on!: boolean;

  @ApiProperty({ enum: NOTIFICATION_LEADS, description: 'Days before the date.' })
  @IsIn(NOTIFICATION_LEADS)
  lead!: NotificationLead;
}

/** The notification settings with every key (S19, ADR 0026). */
export class NotificationPreferencesDto implements NotificationPreferences {
  @ApiProperty({ type: LeadSettingDto, description: 'Default `{ on: true, lead: 1 }`.' })
  rateReminder!: LeadSettingDto;

  @ApiProperty({ description: 'Default `true`.' })
  rateExecuted!: boolean;

  @ApiProperty({ type: LeadSettingDto, description: 'Default `{ on: true, lead: 7 }`.' })
  goalDue!: LeadSettingDto;

  @ApiProperty({ description: 'Default `true`.' })
  goalReached!: boolean;

  @ApiProperty({ description: 'Default `true`.' })
  accountAttention!: boolean;

  @ApiProperty({ description: 'Default `true`. Its notifications come later.' })
  householdActivity!: boolean;

  @ApiProperty({ description: 'Default `true`. Its notifications come later.' })
  exemption80!: boolean;

  @ApiProperty({
    enum: LOCK_SCREEN_MODES,
    description: 'For Web Push, which comes later. Default `noAmounts`.',
  })
  lockScreen!: LockScreenMode;
}

/** Only the keys to change; a setting with a lead time is sent whole. `null` is no value. */
export class NotificationPreferencesUpdateDto implements Partial<NotificationPreferences> {
  @ApiPropertyOptional({ type: LeadSettingDto })
  @IfPresent()
  @IsObject()
  @ValidateNested()
  @Type(() => LeadSettingDto)
  rateReminder?: LeadSettingDto;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  rateExecuted?: boolean;

  @ApiPropertyOptional({ type: LeadSettingDto })
  @IfPresent()
  @IsObject()
  @ValidateNested()
  @Type(() => LeadSettingDto)
  goalDue?: LeadSettingDto;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  goalReached?: boolean;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  accountAttention?: boolean;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  householdActivity?: boolean;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  exemption80?: boolean;

  @ApiPropertyOptional({ enum: LOCK_SCREEN_MODES })
  @IfPresent()
  @IsIn(LOCK_SCREEN_MODES)
  lockScreen?: LockScreenMode;
}
