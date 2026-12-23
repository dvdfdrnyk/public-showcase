import { describe, it } from 'vitest';

/**
 * Test scaffold for MigrateRepoWizard.tsx (Plan 10-04 T7).
 *
 * The component is a client-only React modal. The codebase does not currently
 * ship `@testing-library/react` or `jsdom` in its devDependencies (Plan 10-04
 * orchestrator success criteria forbid modifying package.json), so this file
 * uses the project's established `it.todo` scaffold pattern — Plan 10-06 UAT
 * (or a Phase 11 component-test infra plan) will wire concrete assertions
 * against a jsdom + @testing-library/react harness when the harness lands.
 *
 * Each it.todo captures one behavior promise per the D-NEW-6 + D-NEW-9
 * acceptance criteria:
 */

describe('MigrateRepoWizard — step navigation', () => {
  it.todo('renders step 1 by default when isOpen is true');
  it.todo("step 1 'Next' is disabled until a valid GitHub URL is entered");
  it.todo("step 2 'Next' is disabled until a profile is selected (D-NEW-9)");
});

describe('MigrateRepoWizard — step 3 D-NEW-6 3-way merge', () => {
  it.todo(
    "step 3 renders a single 'Accept profile template' button for action='create' files",
  );
  it.todo(
    "step 3 renders a 'Keep existing (no scaffold)' panel for action='skip' files (D-NEW-6 rename)",
  );
  it.todo(
    "step 3 renders a 3-column side-by-side diff for action='merge' files (v1 / template / repo)",
  );
  it.todo(
    "step 3 picker offers Mine / Theirs / Both / Custom for action='merge' files (D-NEW-6)",
  );
  it.todo("step 3 disables 'Mine' option when v1_content is null (v2.0 NEW-MED-1 reality)");
  it.todo("step 3 'Both' choice concatenates v1_content + separator + repo content");
  it.todo("step 3 'Custom' choice opens inline textarea pre-populated with Theirs default");
  it.todo("step 3 default picker for merge-action files is 'theirs' (least destructive)");
});

describe('MigrateRepoWizard — step 4 D-NEW-9 submission', () => {
  it.todo(
    "step 4 'Migrate' button POSTs to /api/projects/[id]/github/link with body containing top-level `profile` field (D-NEW-9)",
  );
  it.todo(
    "step 4 body scaffold_files content reflects user's picker choice from step 3",
  );
});

describe('MigrateRepoWizard — dirty-state guard', () => {
  it.todo('Escape from step 2+ shows DiscardConfirmDialog');
  it.todo('Discard confirms call onClose; cancel keeps wizard open');
});
