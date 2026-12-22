import {
  type AdminNoticeMailParams,
  type HouseholdInvitationMailParams,
  type Language,
  type MailTemplate,
  type PasswordResetMailParams,
  renderAdminNoticeMail,
  renderHouseholdInvitationMail,
  renderPasswordResetMail,
  renderTestMail,
} from '@fintrack/shared';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { MailTransport } from './smtp-transport.js';

/** Injection token of the SMTP transport; `null` when `SMTP_HOST` is not set (ADR 0001). */
export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');

/** Sending was asked for although mail is not configured; callers check `enabled` first. */
export class MailDisabledError extends Error {
  constructor() {
    super('Mail is not configured (SMTP_HOST is not set)');
    this.name = 'MailDisabledError';
  }
}

/**
 * Delivery failed. The message names only the kind of mail and the library's error code – never
 * an address, a link or the server's reply, which may quote the address.
 */
export class MailDeliveryError extends Error {
  constructor(
    readonly kind: string,
    readonly code: string | null,
  ) {
    super(`Mail delivery failed (${kind}${code === null ? '' : `, ${code}`})`);
    this.name = 'MailDeliveryError';
  }
}

/** The library's error code (`ECONNECTION`, `EAUTH`, `EENVELOPE` …) if it looks like one. */
function errorCode(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[A-Z_]{2,32}$/.test(code) ? code : null;
}

function responseCode(error: unknown): number | null {
  const code = (error as { responseCode?: unknown } | null)?.responseCode;
  return typeof code === 'number' && Number.isInteger(code) ? code : null;
}

/**
 * The mails FinTrack sends (ADR 0001): rendered from the texts in `@fintrack/shared` and delivered
 * through SMTP. Without SMTP it is disabled (`enabled` is false) and every send throws
 * `MailDisabledError`. A failed delivery is logged without personal data (ADR 0019) and thrown
 * as `MailDeliveryError`; what the client learns is the caller's decision.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger('Mail');

  constructor(
    @Optional() @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport | null,
  ) {}

  /** True when SMTP is configured (`GET /api/config` → `mailEnabled`). */
  get enabled(): boolean {
    return this.transport != null;
  }

  sendPasswordReset(to: string, language: Language, params: PasswordResetMailParams) {
    return this.send('passwordReset', to, renderPasswordResetMail(language, params));
  }

  sendHouseholdInvitation(to: string, language: Language, params: HouseholdInvitationMailParams) {
    return this.send('householdInvitation', to, renderHouseholdInvitationMail(language, params));
  }

  sendAdminNotice(to: string, language: Language, params: AdminNoticeMailParams) {
    return this.send('adminNotice', to, renderAdminNoticeMail(language, params));
  }

  sendTestMail(to: string, language: Language) {
    return this.send('testMail', to, renderTestMail(language));
  }

  private async send(kind: string, to: string, mail: MailTemplate): Promise<void> {
    if (this.transport == null) throw new MailDisabledError();
    try {
      await this.transport.send({ to, subject: mail.subject, text: mail.body });
    } catch (error) {
      const code = errorCode(error);
      this.logger.error({
        message: 'Mail delivery failed',
        kind,
        // Not `code`: the log masks that name.
        errorCode: code,
        responseCode: responseCode(error),
      });
      throw new MailDeliveryError(kind, code);
    }
  }
}
