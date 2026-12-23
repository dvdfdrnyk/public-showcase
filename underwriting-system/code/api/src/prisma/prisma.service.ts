import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    // The SUS_DATABASE_URL check is DEFERRED to onModuleInit (not the constructor):
    // Nest's Test.createTestingModule(...).compile() INSTANTIATES every provider
    // (so the full app graph — now including any repo -> PrismaService — compiles)
    // but does NOT call onModuleInit/$connect. Throwing in the constructor would
    // break the AppModule smoke compile + every unit spec that pulls a
    // Prisma-injecting provider into a testing module without a live DB. A missing
    // SUS_DATABASE_URL still fails FAST at app startup (onModuleInit) and at the
    // first query (the adapter has no connection string), so the live contract is
    // unchanged — only the construct-time throw moved.
    const connectionString = process.env.SUS_DATABASE_URL ?? '';
    const adapter = new PrismaPg({ connectionString });
    super({ adapter });
  }

  async onModuleInit() {
    if (!process.env.SUS_DATABASE_URL) {
      throw new Error('SUS_DATABASE_URL environment variable is required');
    }
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
