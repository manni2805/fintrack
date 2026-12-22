import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { redactSensitive } from '../logging/redact.js';
import { MailDeliveryError, MailDisabledError, MailService } from './mail.service.js';
import type { MailTransport, OutgoingMail } from './smtp-transport.js';

const LINK = 'https://fintrack.test/reset-password#token=' + 'A'.repeat(43);

/** Everything written to stdout and stderr while `action` runs. */
async function captureLogs(action: () => Promise<void>): Promise<string> {
  const chunks: string[] = [];
  const capture = (chunk: unknown): boolean => {
    chunks.push(String(chunk));
    return true;
  };
  const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(capture);
  const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(capture);
  try {
    await action();
  } finally {
    stdout.mockRestore();
    stderr.mockRestore();
  }
  return chunks.join('');
}

class RecordingTransport implements MailTransport {
  readonly sent: OutgoingMail[] = [];
  send(mail: OutgoingMail): Promise<void> {
    this.sent.push(mail);
    return Promise.resolve();
  }
}

describe('MailService', () => {
  it('is disabled without a transport and refuses to send', async () => {
    const mail = new MailService(null);
    expect(mail.enabled).toBe(false);
    await expect(
      mail.sendPasswordReset('a@example.test', 'en', { link: LINK, minutes: 30 }),
    ).rejects.toBeInstanceOf(MailDisabledError);
  });

  it('renders the reset mail in the given language', async () => {
    const transport = new RecordingTransport();
    const mail = new MailService(transport);
    expect(mail.enabled).toBe(true);
    await mail.sendPasswordReset('erika@example.test', 'de', { link: LINK, minutes: 30 });
    expect(transport.sent).toHaveLength(1);
    expect(transport.sent[0]).toMatchObject({
      to: 'erika@example.test',
      subject: 'FinTrack: Passwort zurücksetzen',
    });
    expect(transport.sent[0]!.text).toContain(LINK);
  });

  it('renders the invitation mail in the given language', async () => {
    const transport = new RecordingTransport();
    await new MailService(transport).sendHouseholdInvitation('max@example.test', 'en', {
      link: 'https://fintrack.test/invitation#token=' + 'B'.repeat(43),
      inviter: 'Erika',
      household: 'Wir zwei',
      canEdit: false,
      days: 7,
    });
    expect(transport.sent[0]).toMatchObject({
      to: 'max@example.test',
      subject: 'FinTrack: invitation to a household',
    });
  });

  it('logs a failed delivery without address, link or server text and throws a plain error', async () => {
    const failure = Object.assign(
      new Error('550 5.1.1 <erika@example.test>: Recipient address rejected'),
      { code: 'EENVELOPE', responseCode: 550 },
    );
    const mail = new MailService({ send: vi.fn().mockRejectedValue(failure) });
    let thrown: unknown;
    const logs = await captureLogs(async () => {
      try {
        await mail.sendPasswordReset('erika@example.test', 'en', { link: LINK, minutes: 30 });
      } catch (error) {
        thrown = error;
      }
    });
    expect(thrown).toBeInstanceOf(MailDeliveryError);
    expect((thrown as Error).message).not.toContain('erika');
    expect(logs).toContain('passwordReset');
    expect(logs).toContain('EENVELOPE');
    expect(logs).toContain('550');
    expect(logs).not.toContain('erika');
    expect(logs).not.toContain('token=');
    expect(logs).not.toContain('Recipient address rejected');
  });

  it('logs the cause under names that the log does not mask', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    try {
      const failure = Object.assign(new Error('Invalid login'), {
        code: 'EAUTH',
        responseCode: 535,
      });
      const mail = new MailService({ send: vi.fn().mockRejectedValue(failure) });
      await expect(mail.sendTestMail('erika@example.test', 'en')).rejects.toThrow(
        MailDeliveryError,
      );
      expect(redactSensitive(error.mock.calls[0]?.[0])).toEqual({
        message: 'Mail delivery failed',
        kind: 'testMail',
        errorCode: 'EAUTH',
        responseCode: 535,
      });
    } finally {
      error.mockRestore();
    }
  });
});
