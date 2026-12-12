import { describe, expect, it } from 'vitest';
import { createDataSourceOptions } from './data-source-options.js';

describe('createDataSourceOptions', () => {
  const options = createDataSourceOptions({
    host: 'localhost',
    port: 5432,
    name: 'fintrack',
    user: 'fintrack',
    password: 'not-a-secret',
  });

  it('bounds the pool and the wait for a connection, so starvation fails instead of hanging', () => {
    expect(options).toMatchObject({ poolSize: 10, connectTimeoutMS: 10_000 });
  });

  it('never synchronises the schema or logs queries', () => {
    expect(options).toMatchObject({ synchronize: false, migrationsRun: false, logging: false });
  });
});
