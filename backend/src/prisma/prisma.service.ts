import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaMssql } from '@prisma/adapter-mssql';
import { PrismaClient } from '../generated/prisma/client';

/**
 * Prisma client for SQL Server (DATABASE_URL). It connects on the first query,
 * so the API starts even when the database is down; /api/health reports it.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set (see backend/.env.example).');
    super({ adapter: new PrismaMssql(url) });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
