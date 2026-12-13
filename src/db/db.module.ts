// ridejoy-backend/src/db/db.module.ts
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: config.get<string>('DATABASE_URL'),
        autoLoadEntities: true,
        synchronize: false,
        migrations: [join(__dirname, '..', 'migrations', '*.{js,ts}')],
        migrationsRun: true,
        logging: config.get<string>('NODE_ENV') === 'development',
        // Passed to the `pg` pool. The database sits behind Railway's TCP proxy,
        // which silently drops idle connections; without these the pool hands a
        // request a dead socket and it fails with "Connection terminated
        // unexpectedly". Keep-alive holds live connections open, and idle ones
        // are closed by us before the proxy can cut them.
        extra: {
          keepAlive: true,
          idleTimeoutMillis: 300000,
          connectionTimeoutMillis: 10_000,
        },
      }),
    }),
  ],
})
export class DbModule {}
