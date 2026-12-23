import type { Config } from 'jest';

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testRegex: '.*\\.spec\\.ts$|.*\\.e2e-spec\\.ts$',
  transform: { '^.+\\.(t|j)s$': 'ts-jest' },
  collectCoverageFrom: ['src/**/*.(t|j)s', '!src/main.ts'],
  coverageDirectory: './coverage',
  testEnvironment: 'node',
  // The DB-backed e2e suites (bola.e2e + tenancy.e2e) both reset()/seed() the SAME
  // standard_b2b database, so they MUST run sequentially — in parallel one suite's
  // reset corrupts the other's global roster assertions (a pre-existing race, latent
  // until a suite was added that shifted scheduling). maxWorkers:1 serialises them.
  maxWorkers: 1,
  // forceExit because a Prisma/pg pool (+ pg-boss) is left open after the run; jest
  // otherwise hangs in serial mode (no worker to force-kill). Proper fix = close the
  // pool in afterAll (a known follow-up).
  forceExit: true,
  moduleNameMapper: {
    // risk-core lives in the repo's top-level risk-core/ folder; tests run its source.
    '^@23-street/risk-core(.*)$': '<rootDir>/../../../risk-core/code/src$1',
    // jose v6 is ESM-only and breaks ts-jest.
    // PlaidWebhookGuard (Plan 09) is the only consumer; no Jest spec exercises the
    // guard path (the live verification is the key-gated sandbox smoke). Stub it —
    // mirrors apps/api/jest.config.ts.
    '^jose$': '<rootDir>/test/__mocks__/jose.ts',
    // pg-boss v12 is pure ESM and ts-jest can't transform it. The async-bulk job class (Plan 10) injects a MOCK pg-boss in
    // unit tests (PG_BOSS token); the live queue is verified against standard_b2b
    // in the DB-backed run. Stub the static import so the module loads under Jest.
    '^pg-boss$': '<rootDir>/test/__mocks__/pg-boss.ts',
  },
};

export default config;
