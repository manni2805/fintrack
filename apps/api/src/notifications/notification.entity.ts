import type { NotificationKind, NotificationParams, NotificationTarget } from '@fintrack/shared';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * An in-app notification of one user about something in one of their households, or of the kind
 * `admin` about their account (data model: notification, ADR 0026). It holds no text: the web app renders `kind` and `params` in the reader's
 * language. Always read and write it with the `userId` of the signed-in user.
 */
@Entity({ name: 'notification' })
export class Notification {
  /** Server-generated UUID v7, so the newest has the largest id. */
  @PrimaryColumn('uuid')
  id!: string;

  /** The recipient; a member of the household (`fk_notification_household_member`). */
  @Column('uuid')
  userId!: string;

  /** `null` exactly for the kind `admin` (`ck_notification_household_id`). */
  @Column('uuid', { nullable: true })
  householdId!: string | null;

  @Column('text')
  kind!: NotificationKind;

  /**
   * What it is about, for the dedupe key (`uq_notification_dedupe`): the rate of `rateReminder` and
   * `rateExecuted`, the goal of `goalDue` and `goalReached`, the account of `accountAttention`.
   */
  @Column('uuid')
  subjectId!: string;

  /** `YYYY-MM-DD`: the day it is about, the third part of the dedupe key. */
  @Column('date')
  aboutDate!: string;

  @Column('jsonb')
  params!: NotificationParams;

  @Column('jsonb')
  target!: NotificationTarget;

  @Column('timestamptz')
  createdAt!: Date;

  @Column('timestamptz', { nullable: true })
  readAt!: Date | null;
}
