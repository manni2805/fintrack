import { ECDH } from 'node:crypto';
import { base64urlBytes } from '../common/base64url.js';

/** The longest endpoint that is stored (`ck_push_subscription_endpoint`). */
export const PUSH_ENDPOINT_MAX_LENGTH = 2048;

/**
 * The push services the API sends to (ADR 0031), and no others: an endpoint comes from a browser,
 * so without this list a user could make the API send requests to any address (SSRF).
 */
const HOSTS: ReadonlySet<string> = new Set([
  // Google: Chrome, Edge on Android, Opera, Samsung Internet, Brave.
  'fcm.googleapis.com',
  // Mozilla: Firefox.
  'updates.push.services.mozilla.com',
]);
/** Services with changing host names; the leading dot keeps look-alikes such as `evilpush…` out. */
const HOST_SUFFIXES: readonly string[] = [
  // Apple: Safari and every installed web app on an iPhone.
  '.push.apple.com',
  // Microsoft: Edge on Windows.
  '.notify.windows.com',
];

/**
 * Whether the API may send to this endpoint: `https`, a host of the list, no port, no credentials,
 * no fragment. The value must be written exactly as a URL parser writes it, which is how browsers
 * give it out, so no other parser can read another host in it.
 */
export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > PUSH_ENDPOINT_MAX_LENGTH) return false;
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    url.href === value &&
    url.protocol === 'https:' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    url.hash === '' &&
    (HOSTS.has(url.hostname) || HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix)))
  );
}

/** `p256dh`: an uncompressed point on the curve P-256. */
export function isPushPublicKey(value: unknown): value is string {
  const bytes = typeof value === 'string' ? base64urlBytes(value, 65) : null;
  if (bytes === null || bytes[0] !== 0x04) return false;
  try {
    ECDH.convertKey(bytes, 'prime256v1');
    return true;
  } catch {
    return false;
  }
}

/** `auth`: 16 bytes. */
export const isPushAuthSecret = (value: unknown): value is string =>
  typeof value === 'string' && base64urlBytes(value, 16) !== null;
