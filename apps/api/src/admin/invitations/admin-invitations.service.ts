import type { AdminInvitationCreateRequest } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RateLimiter } from '../../auth/rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../../auth/rate-limit/rate-limits.js';
import type { SignedInSession } from '../../auth/session/auth.guard.js';
import { AppInvitationService } from '../../invitations/app-invitation.service.js';
import { requireAdministrator } from '../users/administrator-change.js';
import type { AdminInvitationDto, CreatedAdminInvitationDto } from './admin-invitation.dto.js';
import { invitationNotFound } from './invitation-id.pipe.js';

/**
 * The invitations to this instance (S33, B35, B36, ADR 0010), in every registration mode. None of the
 * changes needs a proof beyond the session (ADR 0030).
 */
@Injectable()
export class AdminInvitationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly invitations: AppInvitationService,
    private readonly limiter: RateLimiter,
  ) {}

  /** The open ones, newest first, those of the CLI too. */
  async list(): Promise<AdminInvitationDto[]> {
    const open = await this.invitations.listOpen();
    return open.map(({ id, note, email, createdAt, expiresAt }) => ({
      id,
      note,
      email,
      createdAt: createdAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    }));
  }

  /** Only the answer has the link; it is never stored or logged. */
  async create(
    { note, email }: AdminInvitationCreateRequest,
    admin: SignedInSession,
    ip: string,
  ): Promise<CreatedAdminInvitationDto> {
    await this.limiter.consume(
      [{ limit: RATE_LIMITS.adminInvitationAccount, subject: admin.userId }],
      ip,
    );
    const created = await this.dataSource.transaction(async (manager) => {
      await requireAdministrator(admin, manager);
      return this.invitations.createIn(
        {
          email: email ?? null,
          note: note === undefined || note === '' ? null : note,
          origin: 'admin',
          createdBy: admin.userId,
          ip,
        },
        manager,
      );
    });
    return { id: created.id, link: created.link, expiresAt: created.expiresAt.toISOString() };
  }

  /** The link stops working at once. 404 if the invitation is not open (any more). */
  async withdraw(invitationId: string, admin: SignedInSession, ip: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await requireAdministrator(admin, manager);
      const by = { userId: admin.userId, ip };
      if (!(await this.invitations.revoke(invitationId, by, manager))) throw invitationNotFound();
    });
  }
}
