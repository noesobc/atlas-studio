import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

/**
 * Prisma client for PostgreSQL (Neon), through node-postgres: the API is a
 * long-running Node server, so it keeps a small pool of TCP connections.
 * DATABASE_URL is Neon's pooled connection string (host with `-pooler`);
 * migrations use the direct one (DIRECT_URL, see prisma.config.ts).
 * It connects on the first query, so the API starts even when the database is
 * down; /api/health reports it.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set (see backend/.env.example).');
    super({ adapter: new PrismaPg({ connectionString: url }) });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
