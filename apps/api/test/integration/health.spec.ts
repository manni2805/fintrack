import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GLOBAL_RATE_LIMIT } from '../../src/http/rate-limit.js';
import { createTestApp, createTestDatabase, testConfig } from './support.js';

describe('GET /api/health (ADR 0015)', () => {
  let app: NestExpressApplication;
  let server: App;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()));
    server = app.getHttpServer() as App;
  });

  afterAll(async () => {
    await app.close();
  });

  it('is never rate limited, so monitoring cannot lock itself out', async () => {
    for (let i = 0; i <= GLOBAL_RATE_LIMIT.limit; i++) {
      const response = await request(server)
        .get('/api/health')
        .set('X-Forwarded-For', '192.0.2.10');
      expect(response.status).toBe(200);
    }
    const response = await request(server).get('/api/health').set('X-Forwarded-For', '192.0.2.10');
    expect(response.headers['x-ratelimit-limit']).toBeUndefined();
  });

  it('answers without touching the database', async () => {
    await app.get(DataSource).destroy();
    const response = await request(server).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });
});
