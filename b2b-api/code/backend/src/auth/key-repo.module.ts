import { Global, Module } from '@nestjs/common';
import { API_KEY_REPO } from './key-repo.interface';
import { PrismaKeyRepo } from './prisma-key-repo';

/**
 * KeyRepoModule (Plan 08) — binds the `API_KEY_REPO` DI token to the live,
 * Postgres-backed PrismaKeyRepo and exports it GLOBALLY.
 *
 * The token is consumed by THREE injection sites across two modules
 * (ApiKeyRegistry in AuthModule, AccountsService in AccountsModule, KeysService
 * in KeysModule). Binding it in one @Global() module — rather than re-providing
 * it in each — keeps a SINGLE repo instance behind the token (one source of
 * persisted key/account state) and avoids the in-memory-fake-vs-Prisma drift the
 * Plan-03 interface boundary was designed to prevent.
 *
 * PrismaService injects into PrismaKeyRepo via the @Global PrismaModule (Plan 01).
 */
@Global()
@Module({
  providers: [{ provide: API_KEY_REPO, useClass: PrismaKeyRepo }],
  exports: [API_KEY_REPO],
})
export class KeyRepoModule {}
