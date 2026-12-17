import 'reflect-metadata';
import { DataSource, DataSourceOptions } from 'typeorm';
import { env } from '../config/env';
import { ENTITIES } from '../entities';
import { SnakeNamingStrategy } from './naming-strategy';

export const dataSourceOptions: DataSourceOptions = {
  type: 'postgres',
  url: env.DATABASE_URL,
  entities: ENTITIES,
  migrations: [__dirname + '/migrations/*.{js,ts}'],
  namingStrategy: new SnakeNamingStrategy(),
  synchronize: false,
  migrationsRun: false,
  logging: ['error'],
};

export default new DataSource(dataSourceOptions);
