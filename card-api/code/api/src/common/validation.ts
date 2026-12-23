import { ValidationPipe } from '@nestjs/common';

/**
 * The API-wide validation pipe (registered as APP_PIPE in app.module.ts).
 *
 * A request body typed with a DTO class is validated with class-validator
 * before the handler runs: a wrong type or a missing field is a 400, never a
 * value of the wrong shape reaching Prisma or the Plaid client. `whitelist`
 * drops any property the DTO does not declare (no mass assignment).
 * Handlers that take a plain object (the monitor's analytics routes, which
 * validate by hand) are left as they are.
 */
export function buildValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    transform: true,
    // The error lists which fields failed, never the values sent.
    validationError: { target: false, value: false },
  });
}
