import { createECDH, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  PUSH_ENDPOINT_MAX_LENGTH,
  isPushAuthSecret,
  isPushEndpoint,
  isPushPublicKey,
} from './push-endpoint.js';

describe('isPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc:APA91b-x_y',
    'https://updates.push.services.mozilla.com/wpush/v2/gAAAAABk',
    'https://web.push.apple.com/QGuQyavXutnMH',
    'https://wns2-par02p.notify.windows.com/w/?token=BQYAAAB%2bx%2f',
  ])('takes the push service of a browser: %s', (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(true);
  });

  it.each([
    ['another host', 'https://example.org/push'],
    ['the server itself', 'https://localhost/push'],
    ['a service in the network of the containers', 'https://postgres/push'],
    ['http', 'http://fcm.googleapis.com/fcm/send/abc'],
    ['another scheme', 'ftp://fcm.googleapis.com/fcm/send/abc'],
    ['a file', 'file:///etc/passwd'],
    ['an IPv4 address', 'https://127.0.0.1/push'],
    ['the metadata service of a cloud', 'https://169.254.169.254/latest/meta-data'],
    ['an IPv4 address as a number', 'https://2130706433/'],
    ['an IPv6 address', 'https://[::1]/push'],
    ['a port', 'https://fcm.googleapis.com:8443/fcm/send/abc'],
    ['the default port written out', 'https://fcm.googleapis.com:443/fcm/send/abc'],
    ['a user name', 'https://user@fcm.googleapis.com/fcm/send/abc'],
    ['credentials', 'https://user:pass@fcm.googleapis.com/fcm/send/abc'],
    ['the host as a user name', 'https://fcm.googleapis.com@example.org/push'],
    ['the host as credentials', 'https://fcm.googleapis.com:x@example.org/push'],
    ['the host in the fragment', 'https://example.org/#fcm.googleapis.com'],
    ['a fragment', 'https://fcm.googleapis.com/fcm/send/abc#x'],
    ['a backslash', 'https://example.org\\@fcm.googleapis.com/x'],
    ['the host as the start of another one', 'https://fcm.googleapis.com.example.org/push'],
    ['a subdomain of an exact host', 'https://evil.fcm.googleapis.com/push'],
    ['another host of the same company', 'https://storage.googleapis.com/bucket'],
    ['a look-alike suffix (Apple)', 'https://evilpush.apple.com/x'],
    ['a look-alike suffix with a hyphen (Apple)', 'https://web-push.apple.com/x'],
    ['the bare suffix (Apple)', 'https://push.apple.com/x'],
    ['a look-alike suffix (Microsoft)', 'https://evilnotify.windows.com/x'],
    ['the suffix in the middle', 'https://a.notify.windows.com.example.org/x'],
    ['a trailing dot', 'https://fcm.googleapis.com./fcm/send/abc'],
    ['upper case, which no browser sends', 'https://FCM.googleapis.com/fcm/send/abc'],
    ['a blank in front', ' https://fcm.googleapis.com/fcm/send/abc'],
    ['a line break', 'https://fcm.googleapis.com/fcm/\nsend'],
    ['look-alike letters', 'https://fcm.googleapis.c\u043em/x'],
    ['a path that climbs', 'https://fcm.googleapis.com/a/../b'],
    ['no URL', 'fcm.googleapis.com'],
    ['nothing', ''],
  ])('refuses %s', (_name, endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(false);
  });

  it('refuses what is no text and what is too long', () => {
    for (const value of [undefined, null, 1, {}, ['https://fcm.googleapis.com/x']]) {
      expect(isPushEndpoint(value)).toBe(false);
    }
    const base = 'https://fcm.googleapis.com/';
    expect(isPushEndpoint(base.padEnd(PUSH_ENDPOINT_MAX_LENGTH, 'a'))).toBe(true);
    expect(isPushEndpoint(base.padEnd(PUSH_ENDPOINT_MAX_LENGTH + 1, 'a'))).toBe(false);
  });
});

describe('the keys of a subscription', () => {
  const point = () => createECDH('prime256v1').generateKeys();

  it('takes a point of the curve and 16 bytes', () => {
    expect(isPushPublicKey(point().toString('base64url'))).toBe(true);
    expect(isPushAuthSecret(randomBytes(16).toString('base64url'))).toBe(true);
  });

  it('refuses another length, padding and a point that is not on the curve', () => {
    const offCurve = point();
    offCurve[64] = (offCurve[64] ?? 0) ^ 1;
    const compressed = createECDH('prime256v1').generateKeys('base64url', 'compressed');
    for (const value of [
      offCurve.toString('base64url'),
      compressed,
      randomBytes(65).fill(4, 0, 1).toString('base64url'),
      `${point().toString('base64url')}=`,
      '',
      null,
    ]) {
      expect(isPushPublicKey(value)).toBe(false);
    }
    for (const value of [
      randomBytes(15).toString('base64url'),
      randomBytes(17).toString('base64url'),
      '=',
      '',
      5,
    ]) {
      expect(isPushAuthSecret(value)).toBe(false);
    }
  });
});
