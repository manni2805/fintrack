import { ErrorCode, MAIL_DISABLED } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { BackgroundTasks } from '../../common/background-tasks.js';
import { ApiException } from '../../http/api-exception.js';
import { clientAddress } from '../../http/client-address.js';
import { mailLanguage } from '../../mail/mail-language.js';
import { MailService } from '../../mail/mail.service.js';
import type { PasswordForgotRequestDto } from '../dto/password-forgot-request.dto.js';
import { RateLimiter, perAddress } from '../rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../rate-limit/rate-limits.js';
import {
  AccountDeactivatedError,
  type CreatedResetLink,
  PasswordResetLinks,
  RESET_LINK_LIFETIME_MS,
} from './password-reset-links.js';

const MINUTE_MS = 60 * 1000;

interface Account {
  id: string;
  email: string;
  has_password: boolean;
  deactivated: boolean;
  language_code: string | null;
}

/**
 * A04 · Reset by mail (ADR 0001, ADR 0012). The answer never reveals whether an account exists:
 * every accepted request answers 204 at once, and the lookup, the link and the mail run after the
 * response, so known and unknown addresses also take the same time. Without SMTP the request is
 * refused for every address alike.
 */
@Injectable()
export class PasswordForgotService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly links: PasswordResetLinks,
    private readonly mail: MailService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
    private readonly background: BackgroundTasks,
  ) {}

  /**
   * 400 `email: MAIL_DISABLED` without SMTP; then the limit per client address, then the one per
   * address as typed (normalised, lower case; counted for unknown addresses too). The rest runs
   * after the response.
   */
  async request(dto: PasswordForgotRequestDto, request: Request): Promise<void> {
    if (!this.mail.enabled) {
      throw new ApiException(
        400,
        ErrorCode.VALIDATION_FAILED,
        {},
        { email: { code: MAIL_DISABLED, params: {} } },
      );
    }
    const ip = clientAddress(request);
    await this.limiter.consume([perAddress(RATE_LIMITS.passwordForgotIp, ip)], ip);
    await this.limiter.consume(
      [{ limit: RATE_LIMITS.passwordForgotAccount, subject: dto.email.toLowerCase() }],
      ip,
    );
    const acceptLanguage = request.headers['accept-language'];
    this.background.run('passwordForgot', () => this.send(dto.email, acceptLanguage, ip));
  }

  /**
   * Audits the request; for an active account with a password, creates a 30-minute link (replacing
   * an older unused one requested by mail) and mails it to the **stored** address in the account's
   * language. A failed delivery is logged by the mail service; the link then expires unused.
   */
  private async send(email: string, acceptLanguage: string | undefined, ip: string) {
    const [account] = (await this.dataSource.query(
      `SELECT u.id, u.email, u.password_hash IS NOT NULL AS has_password,
              u.deactivated_at IS NOT NULL AS deactivated, p.language_code
         FROM app_user u LEFT JOIN user_preferences p ON p.user_id = u.id
        WHERE u.email = CAST($1 AS citext)`,
      [email],
    )) as Account[];
    // Neither has anything to reset: an account without a password (ADR 0024) and a deactivated one
    // (ADR 0030). The answer was the same 204.
    const refused =
      account?.deactivated === true
        ? 'deactivated'
        : account?.has_password === false
          ? 'no_password'
          : null;
    await this.audit.record({
      action: 'auth.password.resetRequested',
      target: account === undefined ? null : { type: 'app_user', id: account.id },
      meta: {
        ip,
        accountFound: account !== undefined,
        ...(refused === null ? {} : { refused }),
      },
    });
    if (account === undefined || refused !== null) return;
    const created = await this.createLink(account.id);
    if (created === null) return;
    await this.mail.sendPasswordReset(
      account.email,
      mailLanguage(account.language_code, acceptLanguage),
      { link: created.link, minutes: RESET_LINK_LIFETIME_MS.self / MINUTE_MS },
    );
  }

  /** The link, or `null` if the account was deactivated since it was looked up. */
  private async createLink(userId: string): Promise<CreatedResetLink | null> {
    try {
      return await this.links.create({ userId, origin: 'self' });
    } catch (error) {
      if (error instanceof AccountDeactivatedError) return null;
      throw error;
    }
  }
}
