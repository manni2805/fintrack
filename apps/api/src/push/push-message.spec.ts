import { createECDH } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptPush, vapidClaims } from '../../test/push-decryption.js';
import { TestDevice, testVapidKeys } from '../../test/push-support.js';
import { PUSH_PADDING_BYTES, encryptPush, paddedJson, pushPayload } from './push-message.js';

/** The example of RFC 8291, section 5 and appendix A. */
const RFC_8291 = {
  plaintext: 'When I grow up, I want to be a watermelon',
  privateKey: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  publicKey:
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  message:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

const payload = (title: string) =>
  pushPayload(
    { title, body: 'Ü – „Urlaub“' },
    { id: 'an-id', tag: 'an-id', language: 'de', path: '/notifications' },
  );

describe('the message for the service worker', () => {
  it('brings an open app to the front without loading it again (ADR 0031)', () => {
    expect(payload('x').notification.data).toEqual({
      id: 'an-id',
      path: '/notifications',
      onActionClick: { default: { operation: 'focusLastFocusedOrOpen', url: '/notifications' } },
    });
  });
});

describe('the encryption of a message', () => {
  it('is read by a browser as RFC 8291 says: the test decrypts its example', () => {
    const keys = createECDH('prime256v1');
    keys.setPrivateKey(Buffer.from(RFC_8291.privateKey, 'base64url'));
    expect(keys.getPublicKey('base64url')).toBe(RFC_8291.publicKey);
    const auth = Buffer.from(RFC_8291.auth, 'base64url');
    const message = Buffer.from(RFC_8291.message, 'base64url');
    expect(decryptPush(message, { keys, auth }).toString()).toBe(RFC_8291.plaintext);
  });

  it('can be decrypted by the device and by nobody else', () => {
    const device = new TestDevice();
    const { headers, body } = encryptPush(
      { endpoint: device.endpoint, ...device.subscription.keys },
      payload('Ziel erreicht'),
      testVapidKeys(),
    );
    expect(JSON.parse(decryptPush(body, device).toString())).toEqual(payload('Ziel erreicht'));
    expect(() => decryptPush(body, new TestDevice())).toThrow();
    expect(body.includes('Ziel')).toBe(false);
    expect(headers).toMatchObject({
      TTL: 86_400,
      Urgency: 'normal',
      'Content-Encoding': 'aes128gcm',
      'Content-Length': body.length,
    });
  });

  it('uses new keys and a new salt for each message', () => {
    const device = new TestDevice();
    const vapid = testVapidKeys();
    const target = { endpoint: device.endpoint, ...device.subscription.keys };
    const [first, second] = [1, 2].map(() => encryptPush(target, payload('x'), vapid).body);
    expect(first?.subarray(0, 86).equals(second!.subarray(0, 86))).toBe(false);
  });

  it('is signed for the push service only, for less than a day', () => {
    const vapid = testVapidKeys();
    const device = new TestDevice('https://web.push.apple.com/secret-path');
    const { headers } = encryptPush(
      { endpoint: device.endpoint, ...device.subscription.keys },
      payload('x'),
      vapid,
    );
    const claims = vapidClaims(String(headers['Authorization']), vapid.publicKey);
    expect(claims).toMatchObject({ aud: 'https://web.push.apple.com', sub: vapid.subject });
    const seconds = Number(claims['exp']) - Date.now() / 1000;
    expect(seconds).toBeGreaterThan(0);
    expect(seconds).toBeLessThanOrEqual(86_400);
    expect(JSON.stringify(headers)).not.toContain('secret-path');
    expect(JSON.stringify(headers)).not.toContain(vapid.privateKey);
  });
});

describe('paddedJson', () => {
  it('has one length for short and long texts and stays the same JSON', () => {
    for (const title of ['', 'x', 'ä'.repeat(100), 'x'.repeat(300)]) {
      const json = paddedJson(payload(title));
      expect(Buffer.byteLength(json)).toBe(PUSH_PADDING_BYTES);
      expect(JSON.parse(json)).toEqual(payload(title));
    }
    expect(Buffer.byteLength(paddedJson(payload('x'.repeat(1024))))).toBe(2 * PUSH_PADDING_BYTES);
  });
});
