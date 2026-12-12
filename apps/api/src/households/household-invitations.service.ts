import { ErrorCode, type HouseholdInvitationStatus } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { newLinkToken, sha256 } from '../auth/session/tokens.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { uuidv7 } from '../common/uuid.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { ApiException } from '../http/api-exception.js';
import { HouseholdAccess } from './access/household-access.js';
import type { HouseholdSummaryDto } from './dto/household.dto.js';
import type {
  CreatedHouseholdInvitationDto,
  HouseholdInvitationDto,
  HouseholdInvitationPageDto,
} from './dto/invitation.dto.js';
import type { HouseholdInvitationVia } from './household-invitation.entity.js';
import { HouseholdsService } from './households.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** A household invitation is valid for 7 days (ADR 0010, B20). */
export const HOUSEHOLD_INVITATION_LIFETIME_MS = 7 * DAY_MS;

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
/** Renewing or revoking an invitation that was accepted (or renewing a revoked one). */
const invitationClosed = () => new ApiException(409, ErrorCode.INVITATION_INVALID);

/**
 * Household invitations by link (B20, B21; ADR 0010, ADR 0012). The token is 256 random bits; only
 * its SHA-256 is stored, the plain token exists only in the link returned once. Invitations by
 * e-mail need SMTP and come with mail.
 */
@Injectable()
export class HouseholdInvitationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: HouseholdAccess,
    private readonly households: HouseholdsService,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'appOrigin'>,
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
  ): Promise<HouseholdInvitationPageDto> {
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
   * Creates a link invitation (not bound to an address) into a shared household. The membership
   * and the policy are checked again under the lock of the household row.
   */
  async create(
    householdId: string,
    userId: string,
    input: { canEdit: boolean },
  ): Promise<IssuedHouseholdInvitation> {
    return this.dataSource.transaction(async (manager) => {
      await this.access.require(userId, householdId, 'invitations.manage', manager, { lock: true });
      const now = this.clock.now();
      const id = uuidv7(now);
      const token = newLinkToken();
      await manager.query(
        `INSERT INTO household_invitation
           (id, household_id, email, via, token_hash, can_edit, created_by, created_at, expires_at)
         VALUES ($1, $2, NULL, 'link', $3, $4, $5, $6, $7)`,
        [
          id,
          householdId,
          sha256(token),
          input.canEdit,
          userId,
          now,
          new Date(now.getTime() + HOUSEHOLD_INVITATION_LIFETIME_MS),
        ],
      );
      await this.audit.record(
        {
          action: 'invitation.household.created',
          actorUserId: userId,
          householdId,
          target: { type: 'household_invitation', id },
          meta: { via: 'link', canEdit: input.canEdit },
        },
        manager,
      );
      return { id, invitation: await this.issued(manager, householdId, id, token), token };
    });
  }

  /**
   * A new token and 7 more days (B21): the old link stops working at once. Only for pending or
   * expired invitations; accepted or revoked ones answer 409 INVITATION_INVALID.
   */
  async renew(
    householdId: string,
    invitationId: string,
    userId: string,
  ): Promise<IssuedHouseholdInvitation> {
    return this.dataSource.transaction(async (manager) => {
      await this.access.require(userId, householdId, 'invitations.manage', manager, { lock: true });
      const row = await this.find(manager, householdId, invitationId);
      if (row.accepted_at !== null || row.revoked_at !== null) throw invitationClosed();
      const now = this.clock.now();
      const token = newLinkToken();
      await manager.query(
        `UPDATE household_invitation SET token_hash = $3, expires_at = $4
          WHERE id = $1 AND household_id = $2`,
        [
          invitationId,
          householdId,
          sha256(token),
          new Date(now.getTime() + HOUSEHOLD_INVITATION_LIFETIME_MS),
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
      return {
        id: invitationId,
        invitation: await this.issued(manager, householdId, invitationId, token),
        token,
      };
    });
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
   * with one conditional update (also bound to the token, so a link renewed meanwhile fails), adds the member, makes the household active and records the
   * acceptance. `invalid` if the
   * household is gone or the invitation no longer pending, `member` if the user already belongs.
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
    return { ...this.toDto(row, this.clock.now()), link: this.link(token) };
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
