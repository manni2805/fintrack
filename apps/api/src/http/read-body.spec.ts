import { type IncomingMessage, type Server, createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BodyTooLarge, readBody } from './read-body.js';

const MAX = 1000;

describe('readBody', () => {
  let server: Server;
  let bytesSeen = 0;
  let outcome: Promise<Buffer>;

  beforeAll(async () => {
    server = createServer((incoming, response) => {
      bytesSeen = 0;
      incoming.on('data', (chunk: Buffer) => (bytesSeen += chunk.length));
      incoming.pause();
      outcome = readBody(incoming, MAX);
      outcome.then(
        (body) => response.end(`read ${body.length}`),
        (error: unknown) => response.writeHead(413).end((error as Error).name),
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  const open = (headers: Record<string, string | number> = {}) =>
    request({ port: (server.address() as AddressInfo).port, method: 'PUT', headers });
  const answerOf = async (call: ReturnType<typeof open>) => {
    const response = await new Promise<IncomingMessage>((resolve, reject) =>
      call.on('response', resolve).on('error', reject),
    );
    let text = '';
    for await (const chunk of response) text += String(chunk);
    return `${response.statusCode} ${text}`;
  };

  it('reads up to the limit, in one or in many pieces', async () => {
    const whole = open();
    whole.end(Buffer.alloc(MAX));
    expect(await answerOf(whole)).toBe('200 read 1000');
    const pieces = open();
    for (let i = 0; i < 10; i += 1) pieces.write(Buffer.alloc(MAX / 10));
    pieces.end();
    expect(await answerOf(pieces)).toBe('200 read 1000');
    const empty = open();
    empty.end();
    expect(await answerOf(empty)).toBe('200 read 0');
  });

  it('refuses a body that says it is too long before the body arrives', async () => {
    const call = open({ 'Content-Length': MAX + 1 });
    call.flushHeaders();
    expect(await answerOf(call)).toBe('413 BodyTooLarge');
    expect(bytesSeen).toBe(0);
    call.destroy();
  });

  it('refuses a body without a length as soon as it is over the limit, not at its end', async () => {
    const call = open();
    call.write(Buffer.alloc(MAX));
    call.write(Buffer.alloc(1));
    // Never ended: the answer comes all the same.
    expect(await answerOf(call)).toBe('413 BodyTooLarge');
    await expect(outcome).rejects.toBeInstanceOf(BodyTooLarge);
    call.destroy();
  });

  it('ends when the client goes away', async () => {
    const call = open({ 'Content-Length': 500 });
    call.on('error', () => undefined);
    const arrived = new Promise((resolve) => server.once('request', resolve));
    call.write(Buffer.alloc(100));
    await arrived;
    call.destroy();
    await expect(outcome).rejects.toThrow('The client closed the connection');
  });
});
