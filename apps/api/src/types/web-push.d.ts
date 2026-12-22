/**
 * The part of `web-push` that FinTrack uses: the encrypted body and the headers of a message. The
 * package has no types of its own. It does not send the request (ADR 0031).
 */
declare module 'web-push' {
  export interface RequestDetails {
    readonly headers: Readonly<Record<string, string | number>>;
    readonly body: Buffer | null;
  }

  export function generateRequestDetails(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options: {
      vapidDetails: { subject: string; publicKey: string; privateKey: string };
      TTL: number;
      urgency: 'normal';
      contentEncoding: 'aes128gcm';
    },
  ): RequestDetails;
}
