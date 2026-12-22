import { type IncomingMessage, type Server, createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { PushPayload } from '@fintrack/shared';
import type { PushRequest } from '../src/push/push-sender.service.js';
import { decryptPush } from './push-decryption.js';
import type { TestDevice } from './push-support.js';

/** A message as it arrived. */
export interface ReceivedPush {
  endpoint: string;
  headers: IncomingMessage['headers'];
  body: Buffer;
}

/** How the service answers; `hang` never does. */
export type PushAnswer = { status: number; headers?: Record<string, string> } | 'hang' | 'reset';

/**
 * A push service on this machine that stands in for all of them. The API reaches it only through
 * `request`, which the tests put in the place of `https.request`; no test sends anything to a real
 * push service.
 */
export class FakePushService {
  readonly received: ReceivedPush[] = [];
  /** The most requests that were open at the same time. */
  mostAtOnce = 0;
  /** The answers for the next requests, in order; without one the service accepts (201). */
  readonly answers: PushAnswer[] = [];
  /** For an endpoint, whatever `answers` has. */
  readonly answerOf = new Map<string, PushAnswer>();
  /** Milliseconds before each answer. */
  delay = 0;
  private open = 0;
  private server!: Server;

  async start(): Promise<void> {
    this.server = createServer((request, response) => {
      this.open += 1;
      this.mostAtOnce = Math.max(this.mostAtOnce, this.open);
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const endpoint = String(request.headers['x-test-endpoint']);
        this.received.push({ endpoint, headers: request.headers, body: Buffer.concat(chunks) });
        const answer = this.answerOf.get(endpoint) ?? this.answers.shift() ?? { status: 201 };
        setTimeout(() => {
          this.open -= 1;
          if (answer === 'hang') return;
          if (answer === 'reset') request.socket.destroy();
          else response.writeHead(answer.status, answer.headers).end('the body of the service');
        }, this.delay);
      });
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  reset(): void {
    this.received.length = 0;
    this.answers.length = 0;
    this.answerOf.clear();
    this.mostAtOnce = 0;
    this.delay = 0;
  }

  /** In the place of `https.request`: the same request, but to this machine. */
  readonly request: PushRequest = (url, options, onResponse) =>
    httpRequest(
      {
        host: '127.0.0.1',
        port: (this.server.address() as AddressInfo).port,
        path: url.pathname + url.search,
        method: options.method,
        headers: { ...(options.headers as Record<string, string>), 'X-Test-Endpoint': url.href },
      },
      onResponse,
    );

  /** What arrived for a device, decrypted with its keys. */
  messagesFor(device: TestDevice): PushPayload[] {
    return this.received
      .filter(({ endpoint }) => endpoint === device.endpoint)
      .map(({ body }) => JSON.parse(decryptPush(body, device).toString()) as PushPayload);
  }
}
