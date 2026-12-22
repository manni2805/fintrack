import type { AdminNotificationEvent } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { BackgroundTasks } from '../../common/background-tasks.js';
import { mailLanguage } from '../../mail/mail-language.js';
import { MailService } from '../../mail/mail.service.js';

/** Mails to a person about what the administrator did with their account (ADR 0030). */
@Injectable()
export class AdminNotices {
  constructor(
    private readonly dataSource: DataSource,
    private readonly mail: MailService,
    private readonly background: BackgroundTasks,
  ) {}

  /**
   * After the commit and after the answer, only with SMTP: to the stored address, in the language of
   * the person. The notification in the app was made with the change, so a mail that fails is only
   * logged and changes nothing.
   */
  send(person: { id: string; email: string }, event: AdminNotificationEvent, at: Date): void {
    if (!this.mail.enabled) return;
    this.background.run('adminNotice', async () => {
      const [row] = (await this.dataSource.query(
        'SELECT language_code FROM user_preferences WHERE user_id = $1',
        [person.id],
      )) as { language_code: string | null }[];
      const language = mailLanguage(row?.language_code, undefined);
      await this.mail.sendAdminNotice(person.email, language, { event, at });
    });
  }
}
