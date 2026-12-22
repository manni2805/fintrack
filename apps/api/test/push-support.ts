import { type ECDH, createECDH, randomBytes, randomUUID } from 'node:crypto';
import type { PushSubscriptionRequest } from '@fintrack/shared';
import type { WebPushConfig } from '../src/config/app-config.js';

/** A new key pair for the instance; no key is stored in the repository. */
export function testVapidKeys(): WebPushConfig {
  const curve = createECDH('prime256v1');
  const publicKey = curve.generateKeys('base64url');
  const privateKey = Buffer.concat([Buffer.alloc(32), curve.getPrivateKey()]).subarray(-32);
  return {
    publicKey,
    privateKey: privateKey.toString('base64url'),
    subject: 'mailto:admin@example.org',
  };
}

/** A browser that subscribed at a push service: what it registers and what it keeps to itself. */
export class TestDevice {
  readonly keys: ECDH = createECDH('prime256v1');
  readonly auth = randomBytes(16);

  constructor(readonly endpoint = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`) {
    this.keys.generateKeys();
  }

  /** The body of `POST /api/push/subscription`. */
  get subscription(): PushSubscriptionRequest {
    return {
      endpoint: this.endpoint,
      keys: {
        p256dh: this.keys.getPublicKey('base64url'),
        auth: this.auth.toString('base64url'),
      },
    };
  }
}
