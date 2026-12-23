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
  moduleNameMapper: {
    '^@23-street/risk-core(.*)$': '<rootDir>/../../../risk-core/code/src$1',
    // jose v6 is ESM-only and breaks ts-jest. PlaidWebhookGuard is the only
    // consumer; its spec supplies its own jose mocks, so the module is stubbed here.
    '^jose$': '<rootDir>/test/__mocks__/jose.ts',
  },
};

export default config;
