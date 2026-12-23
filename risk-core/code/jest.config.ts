import type { Config } from 'jest';

// Mirror of apps/api/jest.config.ts, scoped to the pure @23-street/risk-core
// package. Runs the eligibility unit specs (strategy-classifier, eligibility-gate)
// that moved WITH the code in the D-24 extraction (Phase 09 Plan 02).
const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  roots: ['<rootDir>/src'],
  testRegex: '.*\\.spec\\.ts$',
  transform: { '^.+\\.(t|j)s$': 'ts-jest' },
  collectCoverageFrom: ['src/**/*.(t|j)s', '!src/index.ts'],
  coverageDirectory: './coverage',
  testEnvironment: 'node',
};

export default config;
