import { describe, it, expect } from 'vitest';
import { jwtSecretProblem, MIN_JWT_SECRET_LENGTH } from './jwt-secret';

describe('jwtSecretProblem', () => {
  it('refuses a missing or short secret', () => {
    expect(jwtSecretProblem(undefined)).toMatch(/not set/);
    expect(jwtSecretProblem('')).toMatch(/not set/);
    expect(jwtSecretProblem('a'.repeat(MIN_JWT_SECRET_LENGTH - 1))).toMatch(/at least 32/);
  });

  it('accepts 32 characters or more, such as the demo script\'s random 64-character hex secret', () => {
    expect(jwtSecretProblem('a'.repeat(MIN_JWT_SECRET_LENGTH))).toBeNull();
    expect(jwtSecretProblem('0123456789abcdef'.repeat(4))).toBeNull();
  });
});
