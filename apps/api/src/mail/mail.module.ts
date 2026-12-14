import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { MAIL_TRANSPORT, MailService } from './mail.service.js';
import { createSmtpTransport } from './smtp-transport.js';

/** Mail delivery (ADR 0001): SMTP when `SMTP_HOST` is set, otherwise disabled. */
@Module({
  providers: [
    {
      provide: MAIL_TRANSPORT,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        config.smtp === null ? null : createSmtpTransport(config.smtp),
    },
    MailService,
  ],
  exports: [MailService],
})
export class MailModule {}
