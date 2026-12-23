import { defineConfig } from 'prisma/config';

// Prisma 7 moved the Migrate connection URL out of the datasource block (schema.prisma)
// and into this config file (https://pris.ly/d/config-datasource). The PrismaPg adapter
// supplies the RUNTIME connection (PrismaService); this datasource.url is used ONLY by the
// Prisma CLI (migrate / db) — it is the single SUS DB on host :5434.
//
// We read SUS_DATABASE_URL from the process env directly (not prisma/config's env() helper)
// so a missing var fails LOUD at migrate time with our own message, never silently falling
// back to a wrong database. Per project policy this MUST point at the dedicated SUS Postgres
// on :5434 — never :5432 or :5433 (other local databases).
const url = process.env.SUS_DATABASE_URL;
if (!url) {
  throw new Error(
    'SUS_DATABASE_URL is required for Prisma CLI (migrate/db). Set it to the SUS DB on :5434, e.g. postgresql://sus:sus@localhost:5434/sus',
  );
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: { url },
});
