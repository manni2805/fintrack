import { ErrorCode } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { RateLimiter } from '../../auth/rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../../auth/rate-limit/rate-limits.js';
import type { SignedInSession } from '../../auth/session/auth.guard.js';
import { ApiException } from '../../http/api-exception.js';
import { mailLanguage } from '../../mail/mail-language.js';
import { MailDeliveryError, MailService } from '../../mail/mail.service.js';
import { requireAdministrator } from '../users/administrator-change.js';

/** The test mail of the status (S34, ADR 0030). */
@Injectable()
export class AdminTestMailService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly mail: MailService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
  ) {}

  /**
   * To the stored address of the administrator and nowhere else. The request waits for the mail
   * server, but no transaction does. Every attempt counts, also a failed one; only a mail that was
   * accepted is recorded.
   */
  async send(
    admin: SignedInSession,
    ip: string,
    acceptLanguage: string | undefined,
  ): Promise<void> {
    if (!this.mail.enabled) throw new ApiException(409, ErrorCode.MAIL_DISABLED);
    await this.limiter.consume(
      [{ limit: RATE_LIMITS.adminTestMailAccount, subject: admin.userId }],
      ip,
    );
    const { email, language } = await this.recipient(admin);
    try {
      await this.mail.sendTestMail(email, mailLanguage(language, acceptLanguage));
    } catch (error) {
      // The mail service has logged the cause, without the address.
      if (!(error instanceof MailDeliveryError)) throw error;
      throw new ApiException(503, ErrorCode.MAIL_DELIVERY_FAILED);
    }
    await this.audit.record({
      action: 'admin.mail.tested',
      actorUserId: admin.userId,
      meta: { ip },
    });
  }

  private recipient(admin: SignedInSession): Promise<{ email: string; language: string | null }> {
    return this.dataSource.transaction(async (manager) => {
      await requireAdministrator(admin, manager);
      const [row] = (await manager.query(
        `SELECT u.email, p.language_code AS language
           FROM app_user u LEFT JOIN user_preferences p ON p.user_id = u.id
          WHERE u.id = $1`,
        [admin.userId],
      )) as [{ email: string; language: string | null }];
      return row;
    });
  }
}
