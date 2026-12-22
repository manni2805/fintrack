import http from 'node:http';
import https from 'node:https';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCertificate } from './e2e-certificate.mjs';
import { startProxy } from './e2e-proxy.mjs';

describe('startProxy', () => {
  let api;
  let proxy;
  let cert;
  beforeEach(async () => {
    api = http.createServer((request, response) => {
      response.writeHead(201, [
        ...['Set-Cookie', 'a=1', 'Set-Cookie', 'b=2'],
        ...['X-Seen', `${request.method} ${request.url} ${request.headers['x-forwarded-for']}`],
      ]);
      request.pipe(response);
    });
    await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));
    const certificate = createCertificate('localhost');
    cert = certificate.cert;
    proxy = await startProxy(certificate);
    proxy.forwardTo(api.address().port);
  });
  afterEach(async () => {
    await proxy.close();
    api.close();
  });

  const post = (headers) =>
    new Promise((resolve, reject) => {
      const options = { port: proxy.port, path: '/api/x?y=1', method: 'POST', ca: cert, headers };
      const request = https.request({ host: 'localhost', ...options }, async (response) => {
        const body = (await response.toArray()).join('');
        resolve({ status: response.statusCode, headers: response.headers, body });
      });
      request.on('error', reject);
      request.end('hello');
    });

  it('passes requests and answers on, with the client address a test chose', async () => {
    const { status, headers, body } = await post({ 'X-Forwarded-For': '198.18.0.7' });
    expect({ status, body }).toEqual({ status: 201, body: 'hello' });
    expect(headers['set-cookie']).toEqual(['a=1', 'b=2']);
    expect(headers['x-seen']).toBe('POST /api/x?y=1 198.18.0.7');
  });

  it('names the address of the connection without one', async () => {
    expect((await post({})).headers['x-seen']).toBe('POST /api/x?y=1 127.0.0.1');
  });

  it('hides the API from a browser that asks for it', async () => {
    expect((await post({ 'X-E2E-Unreachable': '1' })).status).toBe(502);
  });

  it('answers 502 while the web server is away', async () => {
    proxy.forwardTo(1);
    expect((await post({})).status).toBe(502);
  });
});
