import {
  type NotificationKind,
  type NotificationParams,
  type NotificationTarget,
  canSeeNotification,
} from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  MEMBERSHIP_COLUMNS,
  type MembershipRow,
  membershipOf,
} from '../households/access/household-access.js';
import type { NotificationDto, NotificationListResponseDto } from './dto/notification.dto.js';

interface NotificationRow extends MembershipRow {
  id: string;
  household_id: string;
  kind: NotificationKind;
  params: NotificationParams;
  target: NotificationTarget;
  created_at: Date;
  read_at: Date | null;
}

const toDto = (row: NotificationRow): NotificationDto => ({
  id: row.id,
  householdId: row.household_id,
  kind: row.kind,
  params: row.params,
  target: row.target,
  createdAt: row.created_at.toISOString(),
  readAt: row.read_at?.toISOString() ?? null,
});

/**
 * The notifications of the signed-in user (S18). The rights are checked again at read time: a user
 * sees a notification only while they may see its area in its household (ADR 0011, ADR 0026); the
 * join with the membership leaves out every household they left. Another user's notification is
 * like one that does not exist (404).
 */
@Injectable()
export class NotificationInbox {
  constructor(private readonly dataSource: DataSource) {}

  /** Every notification the user may see, newest first, with how many are unread. */
  async list(userId: string): Promise<NotificationListResponseDto> {
    const items = (await this.visible(userId)).map(toDto);
    return { items, unreadCount: items.filter((item) => item.readAt === null).length };
  }

  /** The user's notifications (or the one with `id`) whose area they may see now. */
  private async visible(userId: string, id?: string): Promise<NotificationRow[]> {
    const rows = (await this.dataSource.query(
      `SELECT n.id, n.household_id, n.kind, n.params, n.target, n.created_at, n.read_at,
              ${MEMBERSHIP_COLUMNS}
         FROM notification n
         JOIN household h ON h.id = n.household_id
         JOIN household_member m ON m.household_id = n.household_id AND m.user_id = n.user_id
        WHERE n.user_id = $1 AND ($2::uuid IS NULL OR n.id = $2)
        ORDER BY n.created_at DESC, n.id DESC`,
      [userId, id ?? null],
    )) as NotificationRow[];
    return rows.filter((row) => canSeeNotification(membershipOf(row), row.kind));
  }
}
