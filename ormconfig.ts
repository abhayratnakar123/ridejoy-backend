// ridejoy-backend/ormconfig.ts
import { join } from 'node:path';
import 'dotenv/config';
import { DataSource } from 'typeorm';

const ext = __filename.endsWith('.js') ? 'js' : 'ts';
const root = join(__dirname, 'src');

export default new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [join(root, '**', `*.entity.${ext}`)],
  migrations: [join(root, 'migrations', `*.${ext}`)],
  migrationsRun: false,
  synchronize: false,
  logging: process.env.NODE_ENV === 'development',
});
