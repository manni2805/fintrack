import { describe, expect, it } from 'vitest';
import { MailDeliveryError, MailService } from '../../src/mail/mail.service.js';
import { createSmtpTransport } from '../../src/mail/smtp-transport.js';
import { mailpitSmtp, waitForMail, mailsTo } from './mailpit.js';

const LINK = 'https://fintrack.test/reset-password#token=' + 'A'.repeat(43);

describe('mail delivery through SMTP (ADR 0001, Mailpit)', () => {
  it('delivers a plain-text mail from SMTP_FROM in none mode', async () => {
    const mail = new MailService(createSmtpTransport(mailpitSmtp()));
    await mail.sendPasswordReset('delivery-none@example.test', 'de', { link: LINK, minutes: 30 });

    const message = await waitForMail('delivery-none@example.test');
    expect(message.From).toEqual({ Name: 'FinTrack', Address: 'fintrack@example.test' });
    expect(message.To).toEqual([{ Name: '', Address: 'delivery-none@example.test' }]);
    expect(message.Cc ?? []).toEqual([]);
    expect(message.Bcc ?? []).toEqual([]);
    expect(message.Subject).toBe('FinTrack: Passwort zurücksetzen');
    expect(message.Text).toContain(LINK);
    expect(message.HTML).toBe('');
  });

  it('refuses to send in starttls mode when the server offers no STARTTLS', async () => {
    const mail = new MailService(createSmtpTransport(mailpitSmtp({ tlsMode: 'starttls' })));
    await expect(
      mail.sendPasswordReset('delivery-starttls@example.test', 'en', { link: LINK, minutes: 30 }),
    ).rejects.toBeInstanceOf(MailDeliveryError);
    expect(await mailsTo('delivery-starttls@example.test')).toHaveLength(0);
  });

  it('refuses a recipient with a line break before talking to the server', async () => {
    const mail = new MailService(createSmtpTransport(mailpitSmtp()));
    await expect(
      mail.sendPasswordReset('a@example.test\r\nBcc: delivery-bcc@example.test', 'en', {
        link: LINK,
        minutes: 30,
      }),
    ).rejects.toBeInstanceOf(MailDeliveryError);
    expect(await mailsTo('delivery-bcc@example.test')).toHaveLength(0);
  });
});
