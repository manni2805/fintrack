import { createTransport } from 'nodemailer';
import type { SMTPTransportOptions } from 'nodemailer/lib/smtp-transport';
import type { SmtpConfig } from '../config/app-config.js';

/** One plain-text mail to one recipient; every header value is a single line. */
export interface OutgoingMail {
  /** A validated, normalised address (DTO validation or the stored account address). */
  to: string;
  subject: string;
  text: string;
}

/** Delivers a mail or throws; the caller decides what a failure means. */
export interface MailTransport {
  send(mail: OutgoingMail): Promise<void>;
}

const SECOND = 1000;

/**
 * Throws if `value` would break out of its header line. Nodemailer encodes header values, but a
 * line break in a recipient or subject is never intended here, so it is refused outright
 * (defence in depth against header injection, ADR 0001).
 */
export function assertSingleLine(name: string, value: string): void {
  if (/[\r\n\u0085\u2028\u2029]/.test(value)) throw new Error(`${name} must be a single line`);
}

/**
 * Nodemailer options for `SMTP_TLS_MODE` (ADR 0001):
 * - `starttls`: plain connection that must be upgraded with STARTTLS; a server without STARTTLS
 *   fails the delivery instead of receiving the mail in plain text (`requireTLS`).
 * - `implicit`: TLS from the first byte (`secure`).
 * - `none`: never TLS, even if offered – only for a relay on the same host or a trusted network.
 * TLS verifies the certificate and needs TLS 1.2 or newer. Authentication only with user and
 * password. Timeouts are short: the invitation request waits for the delivery.
 */
export function smtpTransportOptions(config: SmtpConfig): SMTPTransportOptions {
  const tls = config.tlsMode !== 'none';
  return {
    host: config.host,
    port: config.port,
    secure: config.tlsMode === 'implicit',
    requireTLS: config.tlsMode === 'starttls',
    ignoreTLS: !tls,
    ...(tls ? { tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' as const } } : {}),
    ...(config.user !== null && config.password !== null
      ? { auth: { user: config.user, pass: config.password } }
      : {}),
    connectionTimeout: 10 * SECOND,
    greetingTimeout: 10 * SECOND,
    socketTimeout: 20 * SECOND,
    // The library's own logger writes addresses and message parts (ADR 0019).
    logger: false,
    debug: false,
  };
}

/**
 * Sends through the configured SMTP server with nodemailer: one connection per mail (FinTrack
 * sends few mails), the sender from `SMTP_FROM`, plain text only, no file or URL access for
 * message contents.
 */
export function createSmtpTransport(config: SmtpConfig): MailTransport {
  const transporter = createTransport(smtpTransportOptions(config));
  return {
    async send(mail: OutgoingMail): Promise<void> {
      assertSingleLine('to', mail.to);
      assertSingleLine('subject', mail.subject);
      await transporter.sendMail({
        from: config.from,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        disableFileAccess: true,
        disableUrlAccess: true,
      });
    },
  };
}
