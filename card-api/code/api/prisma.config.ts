import path from 'node:path';
import { defineConfig } from 'prisma/config';

// `prisma generate` does not need a reachable database, so this config must not
// hard-fail when DATABASE_URL is unset (e.g. a fresh clone running `pnpm build`,
// which now runs db:generate before build). Fall back to a non-connectable
// placeholder for codegen; migrate/runtime still require a real URL — enforced in
// the migrate adapter below, where a live connection is actually used.
const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://placeholder:placeholder@localhost:5432/placeholder';

export default defineConfig({
  earlyAccess: true,
  schema: path.join('prisma', 'schema.prisma'),
  datasource: {
    url: databaseUrl,
  },
  migrate: {
    async adapter() {
      if (!process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL environment variable is required for prisma migrate');
      }
      const { PrismaPg } = await import('@prisma/adapter-pg');
      return new PrismaPg({ connectionString: process.env.DATABASE_URL });
    },
  },
});
