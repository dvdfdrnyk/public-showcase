/**
 * The project form's line for an import the server refused
 * (/api/projects/import): "Import failed." and one sentence for the route's
 * error code, never the code itself or a developer detail. Safe to import in
 * client code.
 *
 * Approved by David (text pass 2026-12-18, rows 59–69).
 */

const PREFIX = 'Import failed.';

const SENTENCES: Readonly<Record<string, string>> = {
  validation: 'Check the project details and try again.',
  app_not_installed_on_org: 'The TeamSync GitHub App is not installed for this repository. Install it and try again.',
  no_github_token: 'This account has no GitHub connection. Sign in with GitHub again and retry.',
  no_repo_access: 'Your GitHub account cannot read this repository.',
  yml_write_failed: 'TeamSync could not add .team-sync.yml to the repository. Try again.',
  db_create_failed: 'The project could not be created. Try again.',
  rate_limited: 'Too many imports in a short time. Try again in a few minutes.',
};

/** Codes whose route detail is already a sentence for the user. */
const DETAIL_IS_A_SENTENCE = new Set(['no_push_access']);

export function importErrorMessage(code: unknown, detail?: unknown): string {
  const key = typeof code === 'string' ? code : '';
  if (DETAIL_IS_A_SENTENCE.has(key) && typeof detail === 'string' && detail) return `${PREFIX} ${detail}`;
  return `${PREFIX} ${SENTENCES[key] ?? 'Try again.'}`;
}
