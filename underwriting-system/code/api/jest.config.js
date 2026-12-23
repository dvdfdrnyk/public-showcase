// Unit-test runner (mirrors b2b-api/backend). Unit specs are *.spec.ts under src/.
// test/ also holds the no-DB schema-shape guard (test/schema.spec.ts), which reads
// schema.prisma as TEXT (no app boot, no DB) — so it runs here in the fast runner.
// The DB-backed / supertest e2e suites also live under test/ but end in
// *.e2e-spec.ts and are excluded by the negative-lookbehind testRegex below; they
// run via test:e2e (./test/jest-e2e.json) gated on an explicit ephemeral
// SUS_DATABASE_URL on :5434 (never unset, never :5432/:5433 — project memory).
/** @type {import('jest').Config} */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testRegex: '.*(?<!\\.e2e)\\.spec\\.ts$',
  transform: { '^.+\\.(t|j)s$': 'ts-jest' },
  collectCoverageFrom: ['src/**/*.(t|j)s', '!src/main.ts'],
  coverageDirectory: './coverage',
  testEnvironment: 'node',
  // forceExit guards against a left-open pino/transport handle hanging the run.
  forceExit: true,
  // serialise DB-touching suites once they exist (mirrors b2b-api maxWorkers:1).
  maxWorkers: 1,
};
