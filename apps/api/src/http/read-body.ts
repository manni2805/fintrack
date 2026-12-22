import type { IncomingMessage } from 'node:http';

/** The body has more bytes than allowed. */
export class BodyTooLarge extends Error {
  override readonly name = 'BodyTooLarge';
}

/** How long the rest of a refused body is thrown away before the answer. */
const DISCARD_MS = 1000;

/**
 * Reads a raw body of at most `maxBytes`. One that is longer is refused from its `Content-Length`, or
 * else with the first byte too many, and nothing of it stays in memory. What the client still sends is
 * thrown away for a moment: a connection closed while it sends would lose it the answer. A body that a
 * parser has read already (JSON, form) counts as empty.
 */
export function readBody(request: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let discarding: NodeJS.Timeout | undefined;

    const settle = (settled: () => void) => {
      clearTimeout(discarding);
      request.off('data', onData).off('end', onEnd).off('close', onClose);
      settled();
    };
    const tooLarge = () => settle(() => reject(new BodyTooLarge()));
    const refuse = () => {
      chunks.length = 0;
      discarding = setTimeout(tooLarge, DISCARD_MS);
    };
    const onData = (chunk: Buffer) => {
      if (discarding !== undefined) return;
      size += chunk.length;
      if (size > maxBytes) refuse();
      else chunks.push(chunk);
    };
    const onEnd = () =>
      discarding === undefined ? settle(() => resolve(Buffer.concat(chunks))) : tooLarge();
    const onClose = () => settle(() => reject(new Error('The client closed the connection')));

    if (request.readableEnded) return onEnd();
    if (request.destroyed) return onClose();
    if (Number(request.headers['content-length'] ?? 0) > maxBytes) refuse();
    request.on('data', onData).on('end', onEnd).on('close', onClose).resume();
  });
}
