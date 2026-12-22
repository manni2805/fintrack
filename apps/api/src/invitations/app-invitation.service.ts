import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { newLinkToken, sha256 } from '../auth/session/tokens.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { uuidv7 } from '../common/uuid.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** An app invitation is valid for 7 days (ADR 0012). */
export const APP_INVITATION_LIFETIME_MS = 7 * DAY_MS;

/** Who created an invitation: the CLI or the administrator in the app. Recorded in the audit log. */
export type InvitationOrigin = 'cli' | 'admin';

export interface NewInvitation {
  /** Already normalised; `null` for a link that anybody can use. */
  email: string | null;
  /** Trimmed, 1 to 60 characters. */
  note?: string | null;
  origin: InvitationOrigin;
  createdBy?: string | null;
  /** The client address of a request; the CLI has none. */
  ip?: string;
}

/** An invitation that can still be used. */
export interface OpenInvitation {
  id: string;
  note: string | null;
  email: string | null;
  createdAt: Date;
  expiresAt: Date;
}

export interface CreatedInvitation {
  id: string;
  /** The plain token: shown once in the link, never stored. */
  token: string;
  /** `APP_URL/invitation#token=…`, the token in the fragment (ADR 0012). */
  link: string;
  expiresAt: Date;
}

/** A pending invitation found by its token. */
export interface UsableInvitation {
  id: string;
  expiresAt: Date;
  boundToEmail: boolean;
  /** True if the invitation is not bound, or bound to exactly the address asked about. */
  emailMatches: boolean;
}

interface InvitationRow {
  id: string;
  expires_at: Date;
  bound: boolean;
  email_matches: boolean;
}

/**
 * App invitations (ADR 0010): created by the administrator in the app or with the CLI, used
 * once during sign-up in registration mode `invite`. The token is 256 random bits; only its
 * SHA-256 is stored, the plain token exists only in the link that is shown once.
 */
@Injectable()
export class AppInvitationService {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'appOrigin'>,
    private readonly audit: AuditService,
  ) {}

  /** `createIn` in a transaction of its own. */
  create(input: NewInvitation): Promise<CreatedInvitation> {
    return this.dataSource.transaction((manager) => this.createIn(input, manager));
  }

  /**
   * Creates an invitation, optionally bound to an e-mail address, and records it in the audit log –
   * without the address, the note or the token.
   */
  async createIn(input: NewInvitation, manager: EntityManager): Promise<CreatedInvitation> {
    const now = this.clock.now();
    const token = newLinkToken();
    const id = uuidv7(now);
    const expiresAt = new Date(now.getTime() + APP_INVITATION_LIFETIME_MS);
    const createdBy = input.createdBy ?? null;
    await manager.query(
      `INSERT INTO app_invitation (id, email, note, token_hash, created_by, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, input.email, input.note ?? null, sha256(token), createdBy, now, expiresAt],
    );
    await this.audit.record(
      {
        action: 'invitation.app.created',
        actorUserId: createdBy,
        target: { type: 'app_invitation', id },
        meta: {
          origin: input.origin,
          boundToEmail: input.email !== null,
          ...(input.ip === undefined ? {} : { ip: input.ip }),
        },
      },
      manager,
    );
    return { id, token, link: this.link(token), expiresAt };
  }

  /** Every invitation that is not used, withdrawn or expired, newest first. */
  async listOpen(): Promise<OpenInvitation[]> {
    return (await this.dataSource.query(
      `SELECT id, note, email, created_at AS "createdAt", expires_at AS "expiresAt"
         FROM app_invitation
        WHERE revoked_at IS NULL AND accepted_at IS NULL AND expires_at > $1
        ORDER BY created_at DESC, id DESC`,
      [this.clock.now()],
    )) as OpenInvitation[];
  }

  /** How many `listOpen` would return. */
  async countOpen(): Promise<number> {
    const [row] = (await this.dataSource.query(
      `SELECT count(*)::int AS open FROM app_invitation
        WHERE revoked_at IS NULL AND accepted_at IS NULL AND expires_at > $1`,
      [this.clock.now()],
    )) as [{ open: number }];
    return row.open;
  }

  /** The link for a token, built from `APP_URL` only (never from the `Host` header). */
  link(token: string): string {
    return `${this.config.appOrigin}/invitation#token=${token}`;
  }

  /**
   * The pending invitation of a token – not revoked, not accepted, not expired – or `null`; the
   * four reasons look the same to the caller. With `email`, also whether the invitation may be used
   * with that address (compared like `app_user.email`: `citext`).
   */
  async findUsable(token: string, email: string | null = null): Promise<UsableInvitation | null> {
    const [row] = (await this.dataSource.query(
      `SELECT id, expires_at, email IS NOT NULL AS bound,
              (email IS NULL OR email = CAST($2 AS citext)) AS email_matches
         FROM app_invitation
        WHERE token_hash = $1 AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at > $3`,
      [sha256(token), email, this.clock.now()],
    )) as InvitationRow[];
    if (row === undefined) return null;
    return {
      id: row.id,
      expiresAt: row.expires_at,
      boundToEmail: row.bound,
      emailMatches: row.email_matches === true,
    };
  }

  /**
   * Marks a pending invitation as accepted by `userId`, inside the sign-up transaction. One
   * conditional update: of two concurrent sign-ups with the same token, the second waits for the
   * first and then finds the invitation accepted. Returns false if it is no longer pending.
   */
  async accept(invitationId: string, userId: string, manager: EntityManager): Promise<boolean> {
    const now = this.clock.now();
    const [, affected] = (await manager.query(
      `UPDATE app_invitation SET accepted_by = $2, accepted_at = $3
        WHERE id = $1 AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at > $3`,
      [invitationId, userId, now],
    )) as [unknown, number];
    return affected === 1;
  }

  /**
   * Withdraws an open invitation and records it, inside the caller's transaction. One conditional
   * update, like `accept`: of a withdrawal and a sign-up at the same moment exactly one succeeds.
   * Returns false if the invitation is unknown or not open any more.
   */
  async revoke(
    invitationId: string,
    by: { userId: string; ip: string },
    manager: EntityManager,
  ): Promise<boolean> {
    const [, affected] = (await manager.query(
      `UPDATE app_invitation SET revoked_at = $2
        WHERE id = $1 AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at > $2`,
      [invitationId, this.clock.now()],
    )) as [unknown, number];
    if (affected === 0) return false;
    await this.audit.record(
      {
        action: 'invitation.app.revoked',
        actorUserId: by.userId,
        target: { type: 'app_invitation', id: invitationId },
        meta: { ip: by.ip },
      },
      manager,
    );
    return true;
  }
}
