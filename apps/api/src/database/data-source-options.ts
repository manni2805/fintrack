import type { DataSourceOptions } from 'typeorm';
import type { DatabaseConfig } from '../config/app-config.js';
import { columnTypes } from './column-types.js';
import { entities } from './entities.js';
import { migrations } from './migrations/index.js';
import { SnakeNamingStrategy } from './snake-naming.strategy.js';

/** Table in which TypeORM records the applied migrations. */
export const MIGRATIONS_TABLE = 'typeorm_migrations';

/**
 * The PostgreSQL connection of the API, the migration command and the TypeORM CLI. The schema is
 * changed by migrations only: `synchronize` and `migrationsRun` are always off.
 */
export function createDataSourceOptions(database: DatabaseConfig): DataSourceOptions {
  return {
    type: 'postgres',
    host: database.host,
    port: database.port,
    database: database.name,
    username: database.user,
    password: database.password,
    applicationName: 'fintrack-api',
    // pg's pool of 10 connections; a request that waits longer than 10 s for one fails (500)
    // instead of hanging forever when the pool is exhausted. Also the timeout for connecting.
    poolSize: 10,
    connectTimeoutMS: 10_000,
    extra: { types: columnTypes() },
    entities,
    migrations,
    migrationsTableName: MIGRATIONS_TABLE,
    migrationsTransactionMode: 'each',
    migrationsRun: false,
    synchronize: false,
    namingStrategy: new SnakeNamingStrategy(),
    // TypeORM's query logging would write SQL parameters, i.e. personal data, to the log.
    logging: false,
  };
}
