/**
 * The session JWT is HS256, so its strength is the secret's strength. The
 * server refuses to start without at least 32 characters (server.ts); the
 * local demo generates a random 64-character secret for each run.
 */
export const MIN_JWT_SECRET_LENGTH = 32;

/** Why the secret is unusable, or null when it is fine. */
export function jwtSecretProblem(secret: string | undefined): string | null {
  if (!secret) return 'JWT_SECRET is not set';
  if (secret.length < MIN_JWT_SECRET_LENGTH) {
    return `JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters (generate one with: openssl rand -hex 32)`;
  }
  return null;
}
