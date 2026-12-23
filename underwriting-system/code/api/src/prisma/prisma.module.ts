import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * PrismaModule — the SUS DB access layer. @Global so every feature module
 * (deals, lenders, parse-jobs, audit, …) can inject PrismaService without
 * re-importing this module. Prisma is the single source of DDL truth (D-08);
 * the Python worker reads/writes the same tables via hand-kept SQLAlchemy models.
 */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
