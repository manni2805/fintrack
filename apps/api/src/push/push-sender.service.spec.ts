import { request as httpsRequest } from 'node:https';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FakePushService, type PushAnswer } from '../../test/fake-push-service.js';
import { PushSender, type PushRequest } from './push-sender.service.js';

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc';
const message = { headers: { TTL: 60, 'Content-Length': 4 }, body: Buffer.from('test') };

describe('PushSender', () => {
  const service = new FakePushService();
  const sender = new PushSender(service.request);
  beforeAll(() => service.start());
  afterAll(() => service.stop());
  afterEach(() => {
    service.reset();
    vi.useRealTimers();
  });

  const send = async (...answers: PushAnswer[]) => {
    service.answers.push(...answers);
    const outcome = await sender.send(ENDPOINT, message);
    return { outcome, requests: service.received.length };
  };

  it('posts the body with the headers to the endpoint', async () => {
    expect(await send()).toEqual({ outcome: { result: 'accepted' }, requests: 1 });
    expect(service.received[0]).toMatchObject({ endpoint: ENDPOINT, headers: { ttl: '60' } });
    expect(service.received[0]?.body.toString()).toBe('test');
  });

  it.each([404, 410])('reports a device that is gone (%i)', async (status) => {
    expect(await send({ status })).toEqual({ outcome: { result: 'gone' }, requests: 1 });
  });

  it.each([400, 401, 403, 413])('does not try %i again', async (status) => {
    const reason = `HTTP_${status}`;
    expect(await send({ status })).toEqual({ outcome: { result: 'failed', reason }, requests: 1 });
  });

  it.each([301, 302, 307, 308])('follows no redirect (%i)', async (status) => {
    const { outcome, requests } = await send({
      status,
      headers: { Location: 'https://fcm.googleapis.com/fcm/send/other' },
    });
    expect(outcome).toEqual({ result: 'failed', reason: `HTTP_${status}` });
    expect(requests).toBe(1);
  });

  it.each([429, 500, 503])('tries %i once more, and only once', async (status) => {
    expect(await send({ status })).toEqual({ outcome: { result: 'accepted' }, requests: 2 });
    service.reset();
    const reason = `HTTP_${status}`;
    expect(await send({ status }, { status }, { status: 201 })).toEqual({
      outcome: { result: 'failed', reason },
      requests: 2,
    });
  });

  it.each(['30', 'Wed, 23 Dec 2026 07:28:00 GMT'])(
    'gives up when the service asks for a long pause (%s)',
    async (retryAfter) => {
      const { requests } = await send({ status: 429, headers: { 'Retry-After': retryAfter } });
      expect(requests).toBe(1);
    },
  );

  it('reports a broken connection by its error class', async () => {
    const outcome = { result: 'failed', reason: 'ECONNRESET' };
    expect(await send('reset')).toEqual({ outcome, requests: 1 });
  });

  it('gives up on a service that does not answer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // Without a server: the request stays open until it is destroyed.
    const destroy = vi.fn();
    const silent = (() => ({ on: vi.fn(), end: vi.fn(), destroy })) as unknown as PushRequest;
    const outcome = new PushSender(silent).send(ENDPOINT, message);
    await vi.advanceTimersByTimeAsync(4000);
    expect(await outcome).toEqual({ result: 'failed', reason: 'TIMEOUT' });
    expect(destroy).toHaveBeenCalledOnce();
  });

  it.each([
    'https://example.org/push',
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://127.0.0.1/',
    'nonsense',
  ])('sends nothing to %s, even if it was stored', async (endpoint) => {
    const request = vi.fn<PushRequest>();
    const outcome = await new PushSender(request).send(endpoint, message);
    expect(outcome).toEqual({ result: 'failed', reason: 'ENDPOINT_REFUSED' });
    expect(request).not.toHaveBeenCalled();
  });

  it('never throws, and an error without a class is unknown', async () => {
    const broken: PushRequest = () => {
      throw new Error(`a message with ${ENDPOINT}`);
    };
    expect(await new PushSender(broken).send(ENDPOINT, message)).toEqual({
      result: 'failed',
      reason: 'UNKNOWN',
    });
  });

  it('has the signature of https.request', () => {
    const real: PushRequest = httpsRequest;
    expect(real).toBeTypeOf('function');
  });
});
