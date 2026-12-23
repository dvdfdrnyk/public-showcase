import { describe, it } from 'vitest';

/**
 * Test scaffold for `code/src/lib/profile-presets.ts` (Plan 10-04 T1).
 *
 * No MongoMemoryServer needed — profile-presets is a static-data module with no
 * I/O. Concrete assertions land in Plan 10-04 T6 + T8 when the consuming routes
 * + wizard component are wired.
 */
describe('profile-presets', () => {
  it.todo("PROFILES contains both 'coding' and 'outreach' keys");
  it.todo('CODING_PROFILE includes README.md and .team-sync.yml');
  it.todo(
    'OUTREACH_PROFILE includes contacts/, conversations/, notes/, pipelines/ placeholders',
  );
  it.todo('renderTemplate interpolates {{title}} and {{description}} variables');
  it.todo('renderTemplate leaves unknown variables empty string');
});
