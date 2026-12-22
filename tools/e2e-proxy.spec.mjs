import { createHash } from 'node:crypto';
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

  describe('a new version of the app', () => {
    const INDEX = '<html><head></head></html>';
    const files = {
      '/index.html': INDEX,
      '/ngsw.json': '{"timestamp":1,"hashTable":{"/a.js":"a"}}',
    };
    let web;
    beforeEach(async () => {
      web = http.createServer((request, response) => {
        const body = files[request.url.split('?')[0]];
        response.writeHead(200, { 'cache-control': 'no-cache', 'content-length': body.length });
        response.end(body);
      });
      await new Promise((resolve) => web.listen(0, '127.0.0.1', resolve));
      proxy.forwardTo(web.address().port);
    });
    afterEach(() => web.close());

    const get = (path, headers = {}) =>
      new Promise((resolve, reject) => {
        const options = { host: 'localhost', port: proxy.port, path, ca: cert, headers };
        const request = https.get(options, async (response) => {
          resolve({ headers: response.headers, body: (await response.toArray()).join('') });
        });
        request.on('error', reject);
      });
    const NEW = { 'X-E2E-New-Version': '1' };

    it('is there for a browser that asks for it, with a hash that fits', async () => {
      const index = await get('/index.html?ngsw-cache-bust=0.1', NEW);
      expect(index.body).toContain('<meta name="e2e-version" content="new">');
      expect(index.headers['cache-control']).toBe('no-cache');
      const manifest = JSON.parse((await get('/ngsw.json?ngsw-cache-bust=0.2', NEW)).body);
      expect(manifest.timestamp).not.toBe(1);
      expect(manifest.hashTable).toEqual({
        '/a.js': 'a',
        '/index.html': createHash('sha1').update(index.body).digest('hex'),
      });
    });

    it('is not there for the others', async () => {
      expect((await get('/index.html')).body).toBe(INDEX);
      expect((await get('/ngsw.json')).body).toBe(files['/ngsw.json']);
    });
  });

  it('answers 502 while the web server is away', async () => {
    proxy.forwardTo(1);
    expect((await post({})).status).toBe(502);
  });
});
