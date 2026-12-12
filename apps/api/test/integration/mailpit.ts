// Reading mails in the integration tests (ADR 0001: tests read mails through the Mailpit API).
// Every test uses recipient addresses of its own under example.test, so parallel test files never
// see each other's mails.
import { inject } from 'vitest';
import type { SmtpConfig } from '../../src/config/app-config.js';

/** The SMTP settings of the test Mailpit: no TLS, no authentication, a fixed sender. */
export function mailpitSmtp(overrides: Partial<SmtpConfig> = {}): SmtpConfig {
  const server = inject('mailpit');
  return {
    host: server.host,
    port: server.smtpPort,
    tlsMode: 'none',
    user: null,
    password: null,
    from: 'FinTrack <fintrack@example.test>',
    ...overrides,
  };
}

export interface MailpitAddress {
  Name: string;
  Address: string;
}

/** The parts of `GET /api/v1/message/{ID}` the tests look at. */
export interface MailpitMessage {
  ID: string;
  From: MailpitAddress;
  To: MailpitAddress[];
  Cc: MailpitAddress[] | null;
  Bcc: MailpitAddress[] | null;
  Subject: string;
  Text: string;
  HTML: string;
}

async function api<T>(path: string): Promise<T> {
  const response = await fetch(`${inject('mailpit').apiUrl}${path}`);
  if (!response.ok) throw new Error(`Mailpit ${path} answered ${response.status}`);
  return (await response.json()) as T;
}

/** Every mail to `address` that Mailpit holds now, oldest first. */
export async function mailsTo(address: string): Promise<MailpitMessage[]> {
  const query = encodeURIComponent(`to:"${address}"`);
  const found = await api<{ messages: { ID: string }[] }>(`/api/v1/search?query=${query}`);
  const messages = await Promise.all(
    found.messages.map(({ ID }) => api<MailpitMessage>(`/api/v1/message/${ID}`)),
  );
  return messages.reverse();
}

/** Waits until `count` mails to `address` arrived (a few seconds at most) and returns them. */
export async function waitForMails(address: string, count: number): Promise<MailpitMessage[]> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const messages = await mailsTo(address);
    if (messages.length >= count) return messages;
    if (Date.now() > deadline) {
      throw new Error(`expected ${count} mail(s) to ${address}, found ${messages.length}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** The one mail to `address`; fails if none arrives. */
export async function waitForMail(address: string): Promise<MailpitMessage> {
  const [message] = await waitForMails(address, 1);
  if (message === undefined) throw new Error(`no mail to ${address}`);
  return message;
}

/** The token in the fragment of the first FinTrack link in a mail. */
export function linkToken(message: MailpitMessage, path: 'reset-password' | 'invitation'): string {
  const match = new RegExp(`https://fintrack\\.test/${path}#token=([A-Za-z0-9_-]{43})`).exec(
    message.Text,
  );
  if (!match?.[1]) throw new Error(`no ${path} link in the mail`);
  return match[1];
}
