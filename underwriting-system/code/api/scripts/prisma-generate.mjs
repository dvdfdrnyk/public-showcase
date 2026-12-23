// Generates the Prisma client that the API code and its tests compile against. Prisma 7 no
// longer generates it on install, so this runs before `pnpm test` and `pnpm test:e2e`
// (the pretest hooks in package.json) and a fresh clone needs no extra step.
//
// Codegen never connects to a database, but prisma.config.ts refuses to load without
// SUS_DATABASE_URL (its guard for migrate). When the variable is unset, a placeholder that is
// never dialed satisfies the guard, as in the Dockerfile's build step. A URL already set is
// left as it is.
import { execSync } from 'node:child_process';

const env = { ...process.env };
env.SUS_DATABASE_URL ||= 'postgresql://placeholder:placeholder@localhost:5434/placeholder';
execSync('prisma generate', { stdio: 'inherit', env });
