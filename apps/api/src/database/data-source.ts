// Data source for the TypeORM CLI (`migration:generate`), compiled to dist/database/data-source.js.
// It reads the DATABASE_* variables like the API. The API itself does not import this file.
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { loadDatabaseConfig } from '../config/app-config.js';
import { createDataSourceOptions } from './data-source-options.js';

export default new DataSource(createDataSourceOptions(loadDatabaseConfig(process.env)));
