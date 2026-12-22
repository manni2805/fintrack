import {
  type AdminNotificationEvent,
  type BankKey,
  DEFAULT_TIME_ZONE,
  EXEMPTION_TIME_ZONE,
  type GoalEvent,
  type HouseholdActivityChange,
  type HouseholdRole,
  NOTIFICATIONS_KEPT,
  type HouseholdNotificationKind,
  type NotificationParams,
  type NotificationTarget,
  canSeeNotification,
  exemptionUsedPercent,
  isNotificationOn,
  notificationPreferences,
  todayIn,
} from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock.js';
import { uuidv7 } from '../common/uuid.js';
import {
  MEMBERSHIP_COLUMNS,
  type MembershipRow,
  membershipOf,
} from '../households/access/household-access.js';
import { householdToday } from '../households/household-day.js';
import { announceNotifications } from '../push/push-outbox.js';
import type { Rate } from '../rates/rate.entity.js';

/** A notification to make for the members of one household; who gets it is decided here. */
export interface NotificationDraft {
  kind: HouseholdNotificationKind;
  /**
   * The rate, goal or account it is about, or for the household activity the change itself; with
   * `kind` and `aboutDate` the dedupe key.
   */
  subjectId: string;
  /** `YYYY-MM-DD`: the day it is about. */
  aboutDate: string;
  params: NotificationParams;
  target: NotificationTarget;
  /** The user who did what it tells; they learn it from the app already (B08). */
  exceptUserId?: string | null;
  /**
   * For reminders: the days until the date. A user gets it only if they asked to be reminded at
   * least as many days before (`lead`).
   */
  daysAhead?: number;
}

/** A change of the membership of one member, for `householdActivity` (ADR 0026). */
export interface MembershipChange {
  memberId: string;
  change: HouseholdActivityChange;
  /** For `role`: the new role. */
  role?: HouseholdRole;
  /** For `canEdit`: the new value. */
  canEdit?: boolean;
}

interface RecipientRow extends MembershipRow {
  user_id: string;
  notifications: unknown;
}

/**
 * Makes the in-app notifications (ADR 0026). Always call `notify` in the transaction of what it
 * tells, under the lock of the household (`lockHousehold`), so a membership that ends meanwhile
 * either takes the new notifications with it or never gets them.
 */
@Injectable()
export class NotificationsService {
  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  /**
   * Stores the drafts for every member who may see their area now (ADR 0011) and has the kind
   * switched on, at most once per user, kind, subject and day, and keeps only the newest
   * `NOTIFICATIONS_KEPT` of each user. Web Push follows after the commit (ADR 0031). Returns how many
   * were made.
   */
  async notify(
    manager: EntityManager,
    householdId: string,
    drafts: readonly NotificationDraft[],
  ): Promise<number> {
    if (drafts.length === 0) return 0;
    const members = (await manager.query(
      `SELECT m.user_id, ${MEMBERSHIP_COLUMNS}, p.notifications
         FROM household h
         JOIN household_member m ON m.household_id = h.id
         LEFT JOIN user_preferences p ON p.user_id = m.user_id
        WHERE h.id = $1`,
      [householdId],
    )) as RecipientRow[];
    const now = this.clock.now();
    const rows = [];
    for (const member of members) {
      const membership = membershipOf(member);
      const preferences = notificationPreferences(member.notifications);
      for (const draft of drafts) {
        if (draft.exceptUserId === member.user_id) continue;
        if (!canSeeNotification(membership, draft.kind)) continue;
        if (!isNotificationOn(preferences, draft.kind)) continue;
        const setting = preferences[draft.kind];
        if (typeof setting !== 'boolean' && (draft.daysAhead ?? 0) > setting.lead) continue;
        rows.push({
          id: uuidv7(now),
          user_id: member.user_id,
          household_id: householdId,
          kind: draft.kind,
          subject_id: draft.subjectId,
          about_date: draft.aboutDate,
          params: draft.params,
          target: draft.target,
          created_at: now.toISOString(),
        });
      }
    }
    if (rows.length === 0) return 0;
    const created = (await manager.query(
      `INSERT INTO notification (id, user_id, household_id, kind, subject_id, about_date, params,
                                 target, created_at)
       SELECT id, user_id, household_id, kind, subject_id, about_date, params, target, created_at
         FROM jsonb_to_recordset($1::jsonb) AS draft(
                id uuid, user_id uuid, household_id uuid, kind text, subject_id uuid,
                about_date date, params jsonb, target jsonb, created_at timestamptz)
       ON CONFLICT (user_id, kind, subject_id, about_date) DO NOTHING
       RETURNING id, user_id`,
      [JSON.stringify(rows)],
    )) as { id: string; user_id: string }[];
    if (created.length > 0) {
      announceNotifications(
        manager,
        created.map((row) => row.id),
      );
      await this.prune(manager, [...new Set(created.map((row) => row.user_id))]);
    }
    return created.length;
  }

  /**
   * `goalReached` for the goals that `events` report reached, about today in the household. A user
   * who made the write (`actorId`) is left out: the app shows them B08. The rate run has no actor.
   */
  async goalsReached(
    manager: EntityManager,
    householdId: string,
    events: readonly GoalEvent[],
    actorId: string | null,
  ): Promise<number> {
    const goalIds = [
      ...new Set(events.filter(({ type }) => type === 'goalReached').map(({ goalId }) => goalId)),
    ];
    if (goalIds.length === 0) return 0;
    const goals = (await manager.query(
      `SELECT id, name, target_cents::text FROM goal
        WHERE household_id = $1 AND id = ANY($2::uuid[])`,
      [householdId, goalIds],
    )) as { id: string; name: string; target_cents: string }[];
    const aboutDate = await householdToday(manager, householdId, this.clock.now());
    return this.notify(
      manager,
      householdId,
      goals.map((goal) => ({
        kind: 'goalReached',
        subjectId: goal.id,
        aboutDate,
        params: { goalName: goal.name, amountCents: Number(goal.target_cents) },
        target: { goalId: goal.id },
        exceptUserId: actorId,
      })),
    );
  }

  /**
   * One `rateExecuted` for the deposits one run booked of a rate, about the date of the last one.
   * When the run caught up on more than one (the API was down), `count` and `totalCents` say so,
   * instead of a notification per date.
   */
  async rateExecuted(
    manager: EntityManager,
    rate: Pick<Rate, 'householdId' | 'goalId' | 'id' | 'amountCents'>,
    dates: readonly string[],
  ): Promise<number> {
    if (dates.length === 0) return 0;
    const [goal] = (await manager.query(
      'SELECT name FROM goal WHERE household_id = $1 AND id = $2',
      [rate.householdId, rate.goalId],
    )) as { name: string }[];
    if (goal === undefined) return 0;
    const date = dates.reduce((last, next) => (next > last ? next : last));
    const params: NotificationParams = { goalName: goal.name, amountCents: rate.amountCents, date };
    if (dates.length > 1) {
      params.count = dates.length;
      params.totalCents = rate.amountCents * dates.length;
    }
    return this.notify(manager, rate.householdId, [
      {
        kind: 'rateExecuted',
        subjectId: rate.id,
        aboutDate: date,
        params,
        target: { goalId: rate.goalId },
      },
    ]);
  }

  /**
   * `householdActivity` for changes of the membership (ADR 0026): to every member who has it
   * switched on, the member it is about included, except `actorId`, who made the change. Call it
   * after the change, so a member who left or was removed is no longer among the recipients. Every
   * change is a subject of its own (a new id), so two changes of a member on one day are both told;
   * a retried request changes nothing and so tells nothing. With `anonymous` (the member's account
   * is being deleted) it names nobody and leads to no member.
   */
  async householdActivity(
    manager: EntityManager,
    householdId: string,
    changes: readonly MembershipChange[],
    actorId: string | null,
    options: { anonymous?: boolean } = {},
  ): Promise<number> {
    if (changes.length === 0) return 0;
    const anonymous = options.anonymous === true;
    const rows = anonymous
      ? []
      : ((await manager.query('SELECT id, name FROM app_user WHERE id = ANY($1::uuid[])', [
          [...new Set(changes.map(({ memberId }) => memberId))],
        ])) as { id: string; name: string }[]);
    const names = new Map(rows.map(({ id, name }) => [id, name]));
    const now = this.clock.now();
    const aboutDate = await householdToday(manager, householdId, now);
    return this.notify(
      manager,
      householdId,
      changes.map(({ memberId, change, role, canEdit }) => {
        const name = names.get(memberId);
        const params: NotificationParams = { change };
        if (name !== undefined) params.memberName = name;
        if (change === 'role' && role !== undefined) params.role = role;
        if (change === 'canEdit' && canEdit !== undefined) params.canEdit = canEdit;
        return {
          kind: 'householdActivity',
          subjectId: uuidv7(now),
          aboutDate,
          params,
          target: anonymous ? {} : { memberId },
          exceptUserId: actorId,
        };
      }),
    );
  }

  /**
   * `admin`: what the administrator of the instance did with this account, or that the user got or
   * lost this role (ADR 0030). It needs no household and no right and cannot be turned off, because
   * it protects the person: somebody could now sign in as them. It does not say who the
   * administrator is. Call it in the transaction of
   * the change; every change is told, also the same one twice on a day.
   */
  async adminActivity(
    manager: EntityManager,
    userId: string,
    event: AdminNotificationEvent,
  ): Promise<void> {
    const now = this.clock.now();
    const id = uuidv7(now);
    await manager.query(
      `INSERT INTO notification (id, user_id, household_id, kind, subject_id, about_date, params,
                                 target, created_at)
       VALUES ($1, $2, NULL, 'admin', $3, $4, $5, '{}', $6)`,
      [id, userId, uuidv7(now), todayIn(DEFAULT_TIME_ZONE, now), { event }, now],
    );
    announceNotifications(manager, [id]);
    await this.prune(manager, [userId]);
  }

  /**
   * `exemption80` (ADR 0026, ADR 0027 point 7): the order is now used to 80 % or more. The caller
   * decides that a change crossed the line (`reachesExemptionNotice`). It goes to the managing user,
   * the member of the private household that holds the order, who also made the change. Every
   * crossing is a subject of its own (a new id), so dropping below and reaching 80 % again on the
   * same day is told again.
   */
  async exemption80(
    manager: EntityManager,
    householdId: string,
    orderId: string,
    use: { usedCents: number; amountCents: number },
  ): Promise<number> {
    const [order] = (await manager.query(
      `SELECT y.tax_year, o.bank_key, o.bank_name,
              array(SELECT coalesce(p.display_name, u.name, '')
                      FROM exemption_year_person yp
                      JOIN person p ON p.household_id = yp.household_id AND p.id = yp.person_id
                      LEFT JOIN app_user u ON u.id = p.user_id
                     WHERE yp.household_id = y.household_id AND yp.exemption_year_id = y.id
                     ORDER BY p.id) AS person_names
         FROM exemption_order o
         JOIN exemption_year y ON y.household_id = o.household_id AND y.id = o.exemption_year_id
        WHERE o.household_id = $1 AND o.id = $2`,
      [householdId, orderId],
    )) as {
      tax_year: number;
      bank_key: BankKey | null;
      bank_name: string | null;
      person_names: string[];
    }[];
    if (order === undefined) return 0;
    const params: NotificationParams = { taxYear: order.tax_year };
    if (order.bank_key !== null) params.bankKey = order.bank_key;
    if (order.bank_name !== null) params.bankName = order.bank_name;
    params.personNames = order.person_names;
    params.percent = exemptionUsedPercent(use.usedCents, use.amountCents);
    const now = this.clock.now();
    return this.notify(manager, householdId, [
      {
        kind: 'exemption80',
        subjectId: uuidv7(now),
        // Tax law: the day in Germany, whatever the time zone of the household (ADR 0032).
        aboutDate: todayIn(EXEMPTION_TIME_ZONE, now),
        params,
        target: { orderId },
      },
    ]);
  }

  /**
   * Takes the name of a user whose account is being deleted out of the household activity of every
   * household (ADR 0026): what is told about them stays, as about a “Deleted user”, like their
   * bookings. Call it in the transaction of the deletion. The rows are locked in id order, like the
   * other writes of notifications.
   */
  async forgetMember(manager: EntityManager, userId: string): Promise<void> {
    await manager.query(
      `UPDATE notification SET params = params - 'memberName', target = target - 'memberId'
        WHERE id IN (
          SELECT id FROM notification
           WHERE kind = 'householdActivity' AND target ->> 'memberId' = $1::text
           ORDER BY id
           FOR UPDATE)`,
      [userId],
    );
  }

  /**
   * Deletes the notifications about a goal, an account or an exemption order that is being deleted:
   * those whose subject it is and those that lead to it, so for a goal also those of its savings
   * rates. Call it in the
   * transaction of the deletion, under the household lock. The rows are locked in id order, like
   * “Mark all as read” does, so the two cannot wait for each other in a circle.
   */
  async forget(
    manager: EntityManager,
    householdId: string,
    deleted: { goalId: string } | { accountId: string } | { orderId: string },
  ): Promise<void> {
    const [key, id] =
      'goalId' in deleted
        ? ['goalId', deleted.goalId]
        : 'accountId' in deleted
          ? ['accountId', deleted.accountId]
          : ['orderId', deleted.orderId];
    await manager.query(
      `DELETE FROM notification WHERE id IN (
         SELECT id FROM notification
          WHERE household_id = $1 AND (subject_id = $2 OR target ->> $3 = $2::text)
          ORDER BY id
          FOR UPDATE)`,
      [householdId, id, key],
    );
  }

  /**
   * Deletes all but the newest notifications of the users.
   *
   * It runs in the transaction of a write (a booking, a rate) but reaches the users' notifications
   * of every household, which other transactions may hold: the prune of a write in another
   * household, “Mark all as read”, the deletion of a goal. Waiting for them could block a booking or
   * end it in a deadlock. So it never waits: it locks what it deletes in a fixed order and skips
   * rows that are locked (`FOR UPDATE SKIP LOCKED`). A skipped row stays one notification longer and
   * goes with the next one; the limit is a bound on storage, not an exact count.
   */
  private async prune(manager: EntityManager, userIds: readonly string[]): Promise<void> {
    await manager.query(
      `DELETE FROM notification WHERE id IN (
         SELECT id FROM notification
          WHERE id IN (
            SELECT id FROM (
              SELECT id, row_number() OVER (PARTITION BY user_id ORDER BY created_at DESC, id DESC) AS n
                FROM notification WHERE user_id = ANY($1::uuid[])
            ) ranked WHERE n > $2)
          ORDER BY id
          FOR UPDATE SKIP LOCKED)`,
      [userIds, NOTIFICATIONS_KEPT],
    );
  }
}
