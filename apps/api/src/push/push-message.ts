import type { Language, PushPayload, PushText } from '@fintrack/shared';
import { generateRequestDetails } from 'web-push';
import type { WebPushConfig } from '../config/app-config.js';

/** How long a push service keeps a message for a device that is off: a day, then it is old news. */
export const PUSH_TTL_SECONDS = 24 * 60 * 60;

/**
 * Every message is filled up to a multiple of this many bytes. The encryption hides the text, but not
 * its length, and with the length of a goal name a push service could tell messages apart.
 */
export const PUSH_PADDING_BYTES = 1024;

/** The address and the keys of a device. */
export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** A message ready to be sent. */
export interface EncryptedPush {
  headers: Record<string, string | number>;
  body: Buffer;
}

/** What the service worker of the app gets. `id` is `null` for a test and for a summary. */
export function pushPayload(
  text: PushText,
  { id, tag, language, path }: { id: string | null; tag: string; language: Language; path: string },
): PushPayload {
  return {
    notification: {
      title: text.title,
      body: text.body,
      tag,
      lang: language,
      data: {
        id,
        path,
        onActionClick: { default: { operation: 'navigateLastFocusedOrOpen', url: path } },
      },
    },
  };
}

/** The payload as JSON, filled up with blanks, which a JSON parser skips. */
export function paddedJson(payload: PushPayload): string {
  const json = JSON.stringify(payload);
  const bytes = Buffer.byteLength(json);
  return (
    json + ' '.repeat((PUSH_PADDING_BYTES - (bytes % PUSH_PADDING_BYTES)) % PUSH_PADDING_BYTES)
  );
}

/**
 * Encrypts a message for one device (RFC 8291) and signs it for its push service (RFC 8292). It
 * takes a few milliseconds of CPU, so the caller does not do it for many devices in one go.
 */
export function encryptPush(
  target: PushTarget,
  payload: PushPayload,
  vapid: WebPushConfig,
): EncryptedPush {
  const { headers, body } = generateRequestDetails(
    { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
    paddedJson(payload),
    {
      vapidDetails: vapid,
      TTL: PUSH_TTL_SECONDS,
      urgency: 'normal',
      contentEncoding: 'aes128gcm',
    },
  );
  if (body === null) throw new Error('web-push made a message without a body');
  return { headers: { ...headers }, body };
}
