import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Pool } from 'pg';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  constructor(private config?: ConfigService) {
    const connectionString =
      config?.get<string>('DATABASE_URL') || process.env.DATABASE_URL || '';
    const pool = new Pool({ connectionString });
    const adapter = new PrismaPg(pool, {
      onConnectionError(err) {
        Logger.error('Database connection error', err);
      },
    });
    super({
      adapter,
      errorFormat: 'pretty',
      log: ['warn', 'error', 'info', { emit: 'event', level: 'query' }],
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  enableShutdownHooks() {
    process.on('beforeExit', () => {
      void this.$disconnect();
    });
  }
}
