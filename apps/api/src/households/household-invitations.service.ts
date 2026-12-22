import { ErrorCode, type HouseholdInvitationStatus, MAIL_DISABLED } from '@fintrack/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { RateLimiter } from '../auth/rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../auth/rate-limit/rate-limits.js';
import { newLinkToken, sha256 } from '../auth/session/tokens.js';
import { keepUser, requireUser } from '../auth/sign-in/lock-user.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { uuidv7 } from '../common/uuid.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { ApiException } from '../http/api-exception.js';
import { mailLanguage } from '../mail/mail-language.js';
import { MailDeliveryError, MailService } from '../mail/mail.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { HouseholdAccess, lockHousehold } from './access/household-access.js';
import type { HouseholdSummaryDto } from './dto/household.dto.js';
import type {
  CreatedHouseholdInvitationDto,
  HouseholdInvitationDto,
  HouseholdInvitationPageDto,
} from './dto/invitation.dto.js';
import type { HouseholdInvitationVia } from './household-invitation.entity.js';
import { HouseholdsService } from './households.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const LIFETIME_DAYS = 7;

/** A household invitation is valid for 7 days (ADR 0010, B20). */
export const HOUSEHOLD_INVITATION_LIFETIME_MS = LIFETIME_DAYS * DAY_MS;

/** Who sends an invitation mail, as the mail shows it. */
interface MailSender {
  household: string;
  name: string | null;
  language: string | null;
}

/** What the mail of an e-mail invitation needs from the request (B20, B21). */
export interface InvitationRequestContext {
  /** The client address, for the audit event of an exceeded rate limit. */
  ip: string;
  /** The fallback when the sending admin has no language stored. */
  acceptLanguage: string | undefined;
}

/** A newly created or renewed invitation with its plain token (shown once, never stored). */
export interface IssuedHouseholdInvitation {
  id: string;
  invitation: CreatedHouseholdInvitationDto;
  token: string;
}

/** A pending household invitation found by its token (A05). */
export interface UsableHouseholdInvitation {
  id: string;
  /** The hash of the token it was found by; using it fails if the invitation was renewed since. */
  tokenHash: Buffer;
  householdId: string;
  householdName: string;
  inviterName: string | null;
  via: HouseholdInvitationVia;
  canEdit: boolean;
  expiresAt: Date;
  boundToEmail: boolean;
  /** Whether the address given to `findUsable` may use it (always true for a link). */
  emailMatches: boolean;
}

interface UsableRow {
  id: string;
  household_id: string;
  household_name: string;
  inviter_name: string | null;
  via: HouseholdInvitationVia;
  can_edit: boolean;
  expires_at: Date;
  bound: boolean;
  email_matches: boolean | null;
}

interface InvitationRow {
  id: string;
  via: HouseholdInvitationVia;
  email: string | null;
  can_edit: boolean;
  created_at: Date;
  expires_at: Date;
  accepted_at: Date | null;
  revoked_at: Date | null;
  invited_by_name: string | null;
}

const INVITATION_SELECT = `
  SELECT i.id, i.via, i.email, i.can_edit, i.created_at, i.expires_at, i.accepted_at,
         i.revoked_at, u.name AS invited_by_name
    FROM household_invitation i
    LEFT JOIN app_user u ON u.id = i.created_by
   WHERE i.household_id = $1`;

/** The derived status (data model): revoked → accepted → expired → pending. */
export function invitationStatus(
  row: Pick<InvitationRow, 'revoked_at' | 'accepted_at' | 'expires_at'>,
  now: Date,
): HouseholdInvitationStatus {
  if (row.revoked_at !== null) return 'revoked';
  if (row.accepted_at !== null) return 'accepted';
  if (row.expires_at.getTime() <= now.getTime()) return 'expired';
  return 'pending';
}

const invitationNotFound = () => new ApiException(404, ErrorCode.NOT_FOUND);
/** Unknown, expired, used or revoked token: the four cases look the same (A05). */
const invitationInvalid = () => new ApiException(404, ErrorCode.INVITATION_INVALID);
/** For calls without an HTTP request (tests, later jobs): no address, no language header. */
const WITHOUT_REQUEST: InvitationRequestContext = { ip: 'unknown', acceptLanguage: undefined };

/** Renewing or revoking an invitation that was accepted (or renewing a revoked one). */
const invitationClosed = () => new ApiException(409, ErrorCode.INVITATION_INVALID);
/** An e-mail invitation needs SMTP (ADR 0001). */
export const mailDisabled = () =>
  new ApiException(
    400,
    ErrorCode.VALIDATION_FAILED,
    {},
    { email: { code: MAIL_DISABLED, params: {} } },
  );

/**
 * Household invitations by link and by e-mail (B20, B21; ADR 0001, ADR 0010, ADR 0012). The token
 * is 256 random bits; only its SHA-256 is stored. The link of a link invitation is returned once;
 * the link of an e-mail invitation is only mailed to the bound address, after the transaction that
 * creates or renews it; a failed delivery is undone, so it leaves nothing behind (503
 * MAIL_DELIVERY_FAILED).
 */
@Injectable()
export class HouseholdInvitationsService {
  private readonly logger = new Logger('HouseholdInvitations');

  constructor(
    private readonly dataSource: DataSource,
    private readonly access: HouseholdAccess,
    private readonly households: HouseholdsService,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'appOrigin'>,
    private readonly mail: MailService,
    private readonly limiter: RateLimiter,
    private readonly notifications: NotificationsService,
  ) {}

  /** The link for a token, built from `APP_URL` only (never from the `Host` header). */
  link(token: string): string {
    return `${this.config.appOrigin}/invitation#token=${token}`;
  }

  /** The household's invitations, newest first, one page. */
  async list(
    householdId: string,
    page: number,
    pageSize: number,
  ): Promise<Omit<HouseholdInvitationPageDto, 'signupAllowed'>> {
    const now = this.clock.now();
    const [count] = (await this.dataSource.query(
      'SELECT count(*)::int AS total FROM household_invitation WHERE household_id = $1',
      [householdId],
    )) as { total: number }[];
    const rows = (await this.dataSource.query(
      `${INVITATION_SELECT} ORDER BY i.created_at DESC, i.id DESC LIMIT $2 OFFSET $3`,
      [householdId, pageSize, (page - 1) * pageSize],
    )) as InvitationRow[];
    return {
      items: rows.map((row) => this.toDto(row, now)),
      total: count?.total ?? 0,
      page,
      pageSize,
    };
  }

  /**
   * Creates an invitation into a shared household: by link (not bound) or, with `email`, bound to
   * that normalised address and mailed to it. The membership and the policy are checked again
   * under the lock of the household row.
   */
  async create(
    householdId: string,
    userId: string,
    input: { canEdit: boolean; email?: string },
    context: InvitationRequestContext = WITHOUT_REQUEST,
  ): Promise<IssuedHouseholdInvitation> {
    if (input.email !== undefined && !this.mail.enabled) throw mailDisabled();
    const email = input.email ?? null;
    const via: HouseholdInvitationVia = email === null ? 'link' : 'email';
    if (email !== null) await this.consumeRecipient(email, context);
    const issued = await this.dataSource.transaction(async (manager) => {
      await this.access.require(userId, householdId, 'invitations.manage', manager, { lock: true });
      const now = this.clock.now();
      const id = uuidv7(now);
      const token = newLinkToken();
      await manager.query(
        `INSERT INTO household_invitation
           (id, household_id, email, via, token_hash, can_edit, created_by, created_at, expires_at)
         VALUES ($1, $2, $8, $9, $3, $4, $5, $6, $7)`,
        [
          id,
          householdId,
          sha256(token),
          input.canEdit,
          userId,
          now,
          new Date(now.getTime() + HOUSEHOLD_INVITATION_LIFETIME_MS),
          email,
          via,
        ],
      );
      await this.audit.record(
        {
          action: 'invitation.household.created',
          actorUserId: userId,
          householdId,
          target: { type: 'household_invitation', id },
          meta: { via, canEdit: input.canEdit },
        },
        manager,
      );
      const invitation = await this.issued(manager, householdId, id, token);
      const mail = email === null ? null : await this.mailSender(manager, householdId, userId);
      return { id, invitation, token, mail };
    });
    const { id } = issued;
    if (email !== null && issued.mail !== null) {
      await this.deliver(email, input.canEdit, issued.token, issued.mail, context, () =>
        // Never delivered, so nobody can have accepted it: the invitation goes again.
        this.undo(householdId, id, userId, false, (manager) =>
          manager.query(
            'DELETE FROM household_invitation WHERE id = $1 AND household_id = $2 AND accepted_at IS NULL',
            [id, householdId],
          ),
        ),
      );
    }
    return { id, invitation: issued.invitation, token: issued.token };
  }

  /**
   * A new token and 7 more days (B21): the old link stops working at once. The invitation now
   * belongs to the admin who renewed it, because they hold the new link. Only for pending or
   * expired invitations; accepted or revoked ones answer 409 INVITATION_INVALID. An e-mail
   * invitation stays bound to its address and is mailed again; without SMTP it cannot be renewed
   * (400 `email: MAIL_DISABLED`).
   */
  async renew(
    householdId: string,
    invitationId: string,
    userId: string,
    context: InvitationRequestContext = WITHOUT_REQUEST,
  ): Promise<IssuedHouseholdInvitation> {
    // The recipient limit is counted before the transaction (no second connection while the
    // household row is locked); the guard has checked membership and permission already. Closed
    // invitations are left to the 409 inside the transaction.
    const [bound] = (await this.dataSource.query(
      `SELECT email FROM household_invitation
        WHERE id = $1 AND household_id = $2 AND via = 'email'
          AND accepted_at IS NULL AND revoked_at IS NULL`,
      [invitationId, householdId],
    )) as { email: string }[];
    if (bound !== undefined) {
      if (!this.mail.enabled) throw mailDisabled();
      await this.consumeRecipient(bound.email, context);
    }
    const renewed = await this.dataSource.transaction(async (manager) => {
      await this.access.require(userId, householdId, 'invitations.manage', manager, { lock: true });
      const row = await this.find(manager, householdId, invitationId);
      if (row.accepted_at !== null || row.revoked_at !== null) throw invitationClosed();
      if (row.via === 'email' && !this.mail.enabled) throw mailDisabled();
      const [previous] = (await manager.query(
        'SELECT token_hash, expires_at, created_by FROM household_invitation WHERE id = $1',
        [invitationId],
      )) as { token_hash: Buffer; expires_at: Date; created_by: string | null }[];
      const now = this.clock.now();
      const token = newLinkToken();
      await manager.query(
        `UPDATE household_invitation SET token_hash = $3, expires_at = $4, created_by = $5
          WHERE id = $1 AND household_id = $2`,
        [
          invitationId,
          householdId,
          sha256(token),
          new Date(now.getTime() + HOUSEHOLD_INVITATION_LIFETIME_MS),
          userId,
        ],
      );
      await this.audit.record(
        {
          action: 'invitation.household.renewed',
          actorUserId: userId,
          householdId,
          target: { type: 'household_invitation', id: invitationId },
        },
        manager,
      );
      const invitation = await this.issued(manager, householdId, invitationId, token);
      const to = row.via === 'email' ? row.email : null;
      const mail = to === null ? null : await this.mailSender(manager, householdId, userId);
      return { invitation, token, to, canEdit: row.can_edit, mail, previous };
    });
    const { to, mail, previous, token } = renewed;
    if (to !== null && mail !== null && previous !== undefined) {
      await this.deliver(to, renewed.canEdit, token, mail, context, () =>
        // The new link never arrived: the old one works again, unless the invitation changed. It is
        // the first sender's again only if they are still an active admin.
        this.undo(householdId, invitationId, userId, true, (manager) =>
          manager.query(
            `UPDATE household_invitation i
                SET token_hash = $3, expires_at = $4,
                    created_by = COALESCE(
                      (SELECT m.user_id FROM household_member m JOIN app_user u ON u.id = m.user_id
                        WHERE m.household_id = i.household_id AND m.user_id = $5
                          AND m.role = 'admin' AND u.deactivated_at IS NULL),
                      i.created_by)
              WHERE id = $1 AND token_hash = $2 AND accepted_at IS NULL AND revoked_at IS NULL`,
            [
              invitationId,
              sha256(token),
              previous.token_hash,
              previous.expires_at,
              previous.created_by,
            ],
          ),
        ),
      );
    }
    return { id: invitationId, invitation: renewed.invitation, token };
  }

  /** Revokes an invitation at once (B21); revoking it again changes nothing. */
  async revoke(householdId: string, invitationId: string, userId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.access.require(userId, householdId, 'invitations.manage', manager, { lock: true });
      const row = await this.find(manager, householdId, invitationId);
      if (row.revoked_at !== null) return;
      if (row.accepted_at !== null) throw invitationClosed();
      await manager.query(
        'UPDATE household_invitation SET revoked_at = $3 WHERE id = $1 AND household_id = $2',
        [invitationId, householdId, this.clock.now()],
      );
      await this.audit.record(
        {
          action: 'invitation.household.revoked',
          actorUserId: userId,
          householdId,
          target: { type: 'household_invitation', id: invitationId },
        },
        manager,
      );
    });
  }

  /**
   * The pending invitation of a token – not revoked, accepted or expired, into a household that is
   * not private – or `null`. With `email`, also whether that address may use it (`citext`).
   */
  async findUsable(
    token: string,
    email: string | null = null,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<UsableHouseholdInvitation | null> {
    const tokenHash = sha256(token);
    const [row] = (await manager.query(
      `SELECT i.id, i.household_id, h.name AS household_name, u.name AS inviter_name, i.via,
              i.can_edit, i.expires_at, i.email IS NOT NULL AS bound,
              (i.email IS NULL OR i.email = CAST($2 AS citext)) AS email_matches
         FROM household_invitation i
         JOIN household h ON h.id = i.household_id
         LEFT JOIN app_user u ON u.id = i.created_by
        WHERE i.token_hash = $1 AND i.revoked_at IS NULL AND i.accepted_at IS NULL
          AND i.expires_at > $3 AND NOT h.is_private`,
      [tokenHash, email, this.clock.now()],
    )) as UsableRow[];
    if (row === undefined) return null;
    return {
      id: row.id,
      tokenHash,
      householdId: row.household_id,
      householdName: row.household_name,
      inviterName: row.inviter_name,
      via: row.via,
      canEdit: row.can_edit,
      expiresAt: row.expires_at,
      boundToEmail: row.bound,
      emailMatches: row.email_matches === true,
    };
  }

  /**
   * A signed-in user accepts an invitation (A05): they join as a member with the invited permission
   * and the household becomes their active one. Errors in this order: 404 INVITATION_INVALID, 403
   * INVITATION_EMAIL_MISMATCH, 409 ALREADY_MEMBER (the invitation stays usable).
   */
  async accept(userId: string, token: string): Promise<HouseholdSummaryDto> {
    return this.dataSource.transaction(async (manager) => {
      const [user] = (await manager.query('SELECT email FROM app_user WHERE id = $1', [
        userId,
      ])) as { email: string }[];
      const invitation = await this.findUsable(token, user?.email ?? null, manager);
      if (invitation === null) throw invitationInvalid();
      if (!invitation.emailMatches) {
        throw new ApiException(403, ErrorCode.INVITATION_EMAIL_MISMATCH);
      }
      const joined = await this.join(manager, invitation, userId);
      if (joined === 'member') throw new ApiException(409, ErrorCode.ALREADY_MEMBER);
      if (joined === 'invalid') throw invitationInvalid();
      return this.households.summary(userId, invitation.householdId, manager);
    });
  }

  /**
   * Inside the caller's transaction: locks the household row (the same order as every household
   * write, so a concurrent leave, dissolve or revoke is serialised), marks the invitation accepted
   * with one conditional update (also bound to the token, so a link renewed meanwhile fails), adds
   * the member, makes the household active, verifies the address of an e-mail invitation and
   * records the acceptance and tells the other members (`householdActivity`, ADR 0026). `invalid`
   * if the household is gone or the invitation no longer pending, `member` if the user already
   * belongs; 401 if the account was deleted meanwhile.
   */
  async join(
    manager: EntityManager,
    invitation: Pick<
      UsableHouseholdInvitation,
      'id' | 'tokenHash' | 'householdId' | 'canEdit' | 'via'
    >,
    userId: string,
  ): Promise<'joined' | 'invalid' | 'member'> {
    const [household] = (await manager.query(
      'SELECT 1 FROM household WHERE id = $1 AND NOT is_private FOR UPDATE',
      [invitation.householdId],
    )) as unknown[];
    if (household === undefined) return 'invalid';
    await requireUser(userId, manager);
    const [member] = (await manager.query(
      'SELECT 1 FROM household_member WHERE household_id = $1 AND user_id = $2',
      [invitation.householdId, userId],
    )) as unknown[];
    if (member !== undefined) return 'member';
    const now = this.clock.now();
    const [, accepted] = (await manager.query(
      `UPDATE household_invitation SET accepted_by = $2, accepted_at = $3
        WHERE id = $1 AND token_hash = $4 AND revoked_at IS NULL AND accepted_at IS NULL
          AND expires_at > $3`,
      [invitation.id, userId, now, invitation.tokenHash],
    )) as [unknown, number];
    if (accepted !== 1) return 'invalid';
    await manager.query(
      `INSERT INTO household_member (household_id, user_id, role, can_edit, joined_at)
       VALUES ($1, $2, 'member', $3, $4)`,
      [invitation.householdId, userId, invitation.canEdit, now],
    );
    await manager.query(
      'UPDATE user_preferences SET active_household_id = $2, updated_at = $3 WHERE user_id = $1',
      [userId, invitation.householdId, now],
    );
    if (invitation.via === 'email') {
      // Only the bound address received the link (it is never shown): accepting it with the
      // account of that address verifies the address. The callers check the match; it is checked
      // here once more, so a careless caller can never verify another address.
      await manager.query(
        `UPDATE app_user u SET email_verified_at = $2
           FROM household_invitation i
          WHERE u.id = $1 AND i.id = $3 AND i.email = u.email AND u.email_verified_at IS NULL`,
        [userId, now, invitation.id],
      );
    }
    await this.audit.record(
      {
        action: 'invitation.household.accepted',
        actorUserId: userId,
        householdId: invitation.householdId,
        target: { type: 'household_invitation', id: invitation.id },
        meta: { via: invitation.via },
      },
      manager,
    );
    await this.notifications.householdActivity(
      manager,
      invitation.householdId,
      [{ memberId: userId, change: 'joined' }],
      userId,
    );
    return 'joined';
  }

  /** One invitation of the household, locked; 404 for an id of another household. */
  private async find(
    manager: EntityManager,
    householdId: string,
    invitationId: string,
  ): Promise<InvitationRow> {
    const [row] = (await manager.query(`${INVITATION_SELECT} AND i.id = $2 FOR UPDATE OF i`, [
      householdId,
      invitationId,
    ])) as InvitationRow[];
    if (row === undefined) throw invitationNotFound();
    return row;
  }

  private async issued(
    manager: EntityManager,
    householdId: string,
    invitationId: string,
    token: string,
  ): Promise<CreatedHouseholdInvitationDto> {
    const row = await this.find(manager, householdId, invitationId);
    return {
      ...this.toDto(row, this.clock.now()),
      link: row.via === 'email' ? null : this.link(token),
    };
  }

  /**
   * Counts one invitation mail to `to` (5 per hour per address from all households) and one for
   * the instance (50 per hour), before any transaction: the limiter uses its own connection, which
   * must never wait behind a row lock.
   */
  private async consumeRecipient(to: string, context: InvitationRequestContext): Promise<void> {
    await this.limiter.consume(
      [
        { limit: RATE_LIMITS.householdInvitationRecipient, subject: to.toLowerCase() },
        { limit: RATE_LIMITS.householdInvitationInstance, subject: 'instance' },
      ],
      context.ip,
    );
  }

  /** Household name, the sending admin's name and language, read inside the transaction. */
  private async mailSender(
    manager: EntityManager,
    householdId: string,
    senderId: string,
  ): Promise<MailSender> {
    const [row] = (await manager.query(
      `SELECT h.name AS household_name, u.name AS sender_name, p.language_code
         FROM household h
        CROSS JOIN app_user u
         LEFT JOIN user_preferences p ON p.user_id = u.id
        WHERE h.id = $1 AND u.id = $2`,
      [householdId, senderId],
    )) as { household_name: string | null; sender_name: string; language_code: string | null }[];
    return {
      household: row?.household_name ?? '',
      name: row?.sender_name ?? null,
      language: row?.language_code ?? null,
    };
  }

  /**
   * Mails the link of an e-mail invitation (B20, B21) **after** its transaction committed, so
   * neither a pool connection nor the household row lock waits for the SMTP server. If the
   * delivery fails, `undo` reverts the creation or renewal in a short second transaction and the
   * request answers 503 MAIL_DELIVERY_FAILED without the cause; the mail service has logged it
   * without personal data. The mail names the admin who sends it and uses that admin's language
   * (ADR 0001: the inviter's language), then `Accept-Language`, then English.
   */
  private async deliver(
    to: string,
    canEdit: boolean,
    token: string,
    sender: MailSender,
    context: InvitationRequestContext,
    undo: () => Promise<void>,
  ): Promise<void> {
    try {
      await this.mail.sendHouseholdInvitation(
        to,
        mailLanguage(sender.language, context.acceptLanguage),
        {
          link: this.link(token),
          inviter: sender.name,
          household: sender.household,
          canEdit,
          days: LIFETIME_DAYS,
        },
      );
    } catch (error) {
      if (!(error instanceof MailDeliveryError)) throw error;
      try {
        await undo();
      } catch (undoError) {
        // The admin still learns that nothing was delivered and can revoke the invitation.
        this.logger.error({
          message: 'Undoing an undelivered invitation failed',
          error: undoError instanceof Error ? undoError.name : typeof undoError,
        });
      }
      throw new ApiException(503, ErrorCode.MAIL_DELIVERY_FAILED);
    }
  }

  /**
   * Reverts an undelivered invitation mail and records it (`invitation.household.mailFailed`);
   * `meta.reverted` is false when the invitation changed meanwhile and was left as it is.
   */
  private async undo(
    householdId: string,
    invitationId: string,
    userId: string,
    renewal: boolean,
    revert: (manager: EntityManager) => Promise<unknown>,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      // Memberships do not change from here on.
      await lockHousehold(manager, householdId);
      // The sender may have deleted the account while the mail was on its way.
      const senderExists = await keepUser(userId, manager);
      const [, affected] = (await revert(manager)) as [unknown, number];
      await this.audit.record(
        {
          action: 'invitation.household.mailFailed',
          actorUserId: senderExists ? userId : null,
          householdId,
          target: { type: 'household_invitation', id: invitationId },
          meta: { renewal, reverted: affected === 1 },
        },
        manager,
      );
    });
  }

  private toDto(row: InvitationRow, now: Date): HouseholdInvitationDto {
    return {
      id: row.id,
      via: row.via,
      email: row.email,
      status: invitationStatus(row, now),
      canEdit: row.can_edit,
      createdAt: row.created_at.toISOString(),
      expiresAt: row.expires_at.toISOString(),
      invitedByName: row.invited_by_name,
    };
  }
}
