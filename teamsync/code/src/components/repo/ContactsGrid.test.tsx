/**
 * Test scaffold for ContactsGrid component (Plan 11-04 T9).
 *
 * `it.todo` placeholders matching the v1 testing convention (tdd_mode=false).
 * Tests are implemented in a future TDD wave or as part of Plan 11-05's
 * integration coverage.
 */
import { describe, it } from 'vitest';

describe('ContactsGrid', () => {
  it.todo('renders 3-col grid on desktop (md+ breakpoint)');
  it.todo('renders 1-col grid on mobile (default breakpoint)');
  it.todo('renders skeleton placeholders during fetch');
  it.todo('renders empty state when contact_paths is empty');
  it.todo('renders card with avatar img when frontmatter.avatar present');
  it.todo('renders card body via MarkdownRenderer');
  it.todo('falls back to raw markdown render when required frontmatter field is missing');
});
