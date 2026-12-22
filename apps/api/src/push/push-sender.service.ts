import type { ClientRequest, IncomingMessage, RequestOptions } from 'node:http';
import { Inject, Injectable } from '@nestjs/common';
import type { EncryptedPush } from './push-message.js';
import { isPushEndpoint } from './push-endpoint.js';

/** `https.request`; the tests put a push service on this machine here (no setting does that). */
export type PushRequest = (
  url: URL,
  options: RequestOptions,
  onResponse: (response: IncomingMessage) => void,
) => ClientRequest;
export const PUSH_REQUEST = Symbol('PUSH_REQUEST');

/** The time for one attempt, from the name lookup to the status of the answer. */
export const PUSH_TIMEOUT_MS = 4000;
/** The pause before the only second attempt. */
export const PUSH_RETRY_MS = 1000;

/**
 * What became of a message:
 * - `accepted`: the push service took it;
 * - `gone`: the device no longer exists there, its subscription is to be deleted;
 * - `failed`: anything else. `reason` is an error class such as `HTTP_403` or `ECONNREFUSED`; it
 *   never has the endpoint, a key or a text, so it can be logged.
 */
export type PushOutcome =
  { result: 'accepted' } | { result: 'gone' } | { result: 'failed'; reason: string };

interface Attempt {
  outcome: PushOutcome;
  /** The push service is busy or has an error of its own: a second attempt may help. */
  retry: boolean;
}

const failed = (reason: string): PushOutcome => ({ result: 'failed', reason });

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Whether the service asks to wait longer than the pause; a date counts as longer. */
function asksToWait(response: IncomingMessage): boolean {
  const value = response.headers['retry-after'];
  return value !== undefined && !(Number(value) * 1000 <= PUSH_RETRY_MS);
}

function attemptOf(response: IncomingMessage): Attempt {
  const status = response.statusCode ?? 0;
  if (status >= 200 && status < 300) return { outcome: { result: 'accepted' }, retry: false };
  if (status === 404 || status === 410) return { outcome: { result: 'gone' }, retry: false };
  // A redirect ends here too: following it would leave the list of push services.
  const busy = status === 429 || status >= 500;
  return { outcome: failed(`HTTP_${status}`), retry: busy && !asksToWait(response) };
}

/**
 * Sends encrypted messages to the push services (ADR 0031). It follows no redirect, reads no body
 * of an answer and gives up after `PUSH_TIMEOUT_MS`. It never throws.
 */
@Injectable()
export class PushSender {
  constructor(@Inject(PUSH_REQUEST) private readonly request: PushRequest) {}

  /** At most two attempts; the second one only when the push service is busy. */
  async send(endpoint: string, message: EncryptedPush): Promise<PushOutcome> {
    // Checked when it was stored; once more, because this is where a request leaves the server.
    if (!isPushEndpoint(endpoint)) return failed('ENDPOINT_REFUSED');
    const first = await this.attempt(endpoint, message);
    if (!first.retry) return first.outcome;
    await pause(PUSH_RETRY_MS);
    return (await this.attempt(endpoint, message)).outcome;
  }

  private attempt(endpoint: string, message: EncryptedPush): Promise<Attempt> {
    return new Promise((resolve) => {
      const fail = (error: unknown) => {
        clearTimeout(deadline);
        const code = (error as { code?: unknown } | null)?.code;
        resolve({ outcome: failed(typeof code === 'string' ? code : 'UNKNOWN'), retry: false });
      };
      let request: ClientRequest | undefined;
      // Of the whole attempt: the timeout of the socket starts again with every byte.
      const deadline = setTimeout(() => {
        fail({ code: 'TIMEOUT' });
        request?.destroy();
      }, PUSH_TIMEOUT_MS);
      try {
        request = this.request(
          new URL(endpoint),
          { method: 'POST', headers: message.headers },
          (response) => {
            clearTimeout(deadline);
            resolve(attemptOf(response));
            // The body is of no use and has no limit.
            response.on('error', () => undefined);
            response.destroy();
          },
        );
        // Stays for the connection that `destroy` breaks off; `resolve` counts only once.
        request.on('error', fail);
        request.end(message.body);
      } catch (error) {
        fail(error);
      }
    });
  }
}
