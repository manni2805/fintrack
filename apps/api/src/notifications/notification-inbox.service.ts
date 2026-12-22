import {
  ErrorCode,
  type NotificationKind,
  type NotificationParams,
  type NotificationTarget,
  type NotificationUpdateRequest,
  canSeeNotification,
} from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock.js';
import {
  MEMBERSHIP_COLUMNS,
  type MembershipRow,
  isUuid,
  membershipOf,
} from '../households/access/household-access.js';
import { ApiException } from '../http/api-exception.js';
import type { NotificationDto, NotificationListResponseDto } from './dto/notification.dto.js';

interface NotificationRow extends MembershipRow {
  id: string;
  household_id: string | null;
  kind: NotificationKind;
  params: NotificationParams;
  target: NotificationTarget;
  created_at: Date;
  read_at: Date | null;
}

const notFound = () => new ApiException(404, ErrorCode.NOT_FOUND);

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
 * join with the membership leaves out every household they left. One of the administration has no
 * household and is always seen. Another user's notification is like one that does not exist (404).
 */
@Injectable()
export class NotificationInbox {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Every notification the user may see, newest first, with how many are unread. */
  async list(userId: string): Promise<NotificationListResponseDto> {
    const items = (await this.visible(userId)).map(toDto);
    return { items, unreadCount: items.filter((item) => item.readAt === null).length };
  }

  /** Marks one notification as read; one that was read keeps its time. */
  async markRead(
    userId: string,
    id: string,
    change: NotificationUpdateRequest,
  ): Promise<NotificationDto> {
    if (!isUuid(id)) throw notFound();
    const [row] = await this.visible(userId, id.toLowerCase());
    if (row === undefined) throw notFound();
    const [[updated]] = (await this.dataSource.query(
      `UPDATE notification SET read_at = coalesce(read_at, $3)
        WHERE id = $1 AND user_id = $2 RETURNING read_at`,
      [row.id, userId, change.read ? this.clock.now() : null],
    )) as [{ read_at: Date }[], number];
    // Gone in the meantime: its membership ended.
    if (updated === undefined) throw notFound();
    return toDto({ ...row, read_at: updated.read_at });
  }

  /** Marks every unread notification the user may see as read. */
  async markAllRead(userId: string): Promise<void> {
    const unread = (await this.visible(userId)).filter((row) => row.read_at === null);
    if (unread.length === 0) return;
    // The rows are locked in id order, like the deletion of a goal or an account does, so the two
    // cannot wait for each other in a circle.
    await this.dataSource.query(
      `UPDATE notification SET read_at = $3
        WHERE id IN (
          SELECT id FROM notification
           WHERE user_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL
           ORDER BY id
           FOR UPDATE)`,
      [userId, unread.map((row) => row.id), this.clock.now()],
    );
  }

  /** The user's notifications (or the one with `id`) whose area they may see now. */
  private async visible(userId: string, id?: string): Promise<NotificationRow[]> {
    const rows = (await this.dataSource.query(
      `SELECT n.id, n.household_id, n.kind, n.params, n.target, n.created_at, n.read_at,
              ${MEMBERSHIP_COLUMNS}
         FROM notification n
         LEFT JOIN household h ON h.id = n.household_id
         LEFT JOIN household_member m ON m.household_id = n.household_id AND m.user_id = n.user_id
        WHERE n.user_id = $1 AND ($2::uuid IS NULL OR n.id = $2)
          AND (n.household_id IS NULL OR m.user_id IS NOT NULL)
        ORDER BY n.created_at DESC, n.id DESC`,
      [userId, id ?? null],
    )) as NotificationRow[];
    return rows.filter(
      (row) => row.kind === 'admin' || canSeeNotification(membershipOf(row), row.kind),
    );
  }
}
