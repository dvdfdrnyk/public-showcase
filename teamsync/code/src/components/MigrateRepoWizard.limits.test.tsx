// @vitest-environment jsdom
/**
 * The migrate wizard's fields take their limits from lib/limits.ts: the repo
 * URL (TEXT.repoUrl) and the two scaffold-content textareas, Customize and
 * Custom (TEXT.scaffoldFile, the link route's own limit per file).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import MigrateRepoWizard, { MIGRATE_TEXT, type PreviewResult } from './MigrateRepoWizard';
import { importErrorMessage } from '@/lib/import-error';
import { TEXT } from '@/lib/limits';

const PREVIEW: PreviewResult = {
  access: true,
  can_push: true,
  app_installed: true,
  default_branch: 'main',
  populated: true,
  repo_url: 'https://github.com/acme/widgets',
  files: [
    { path: 'NEW.md', action: 'create', existing_content: null, template_content: '# New', v1_content: null, description: 'new file' },
    { path: 'README.md', action: 'merge', existing_content: '# Readme', template_content: '# Template', v1_content: null, description: 'merge file' },
  ],
};

beforeEach(() => {
  global.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => PREVIEW })) as unknown as typeof fetch;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderWizard() {
  render(
    <MigrateRepoWizard isOpen project={{ _id: 'p1', title: 'Widgets', description: '' }} onClose={vi.fn()} onSuccess={vi.fn()} />,
  );
}

describe('MigrateRepoWizard field limits', () => {
  it('the repo URL holds at most TEXT.repoUrl (200) characters', () => {
    renderWizard();
    expect((screen.getByLabelText('GitHub repository URL') as HTMLInputElement).maxLength).toBe(TEXT.repoUrl);
    expect(TEXT.repoUrl).toBe(200);
  });

  it('the Customize and Custom scaffold textareas hold at most TEXT.scaffoldFile (100,000) characters', async () => {
    renderWizard();
    fireEvent.change(screen.getByLabelText('GitHub repository URL'), { target: { value: 'https://github.com/acme/widgets' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByDisplayValue('coding'));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    // Step 3: the create file's Customize textarea (inside <details>).
    const customize = await screen.findByDisplayValue('# New');
    expect((customize as HTMLTextAreaElement).maxLength).toBe(100_000);

    // The merge file's Custom choice opens its textarea.
    fireEvent.click(screen.getByRole('button', { name: 'custom' }));
    const custom = screen.getByLabelText('Custom content for README.md') as HTMLTextAreaElement;
    expect(custom.maxLength).toBe(100_000);
  });
});

describe('MigrateRepoWizard refusals never show a code or a status', () => {
  const json = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });

  function toStep2() {
    renderWizard();
    fireEvent.change(screen.getByLabelText('GitHub repository URL'), { target: { value: 'https://github.com/acme/widgets' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByDisplayValue('coding'));
  }

  it.each([
    [429, { error: 'rate_limited' }, 'Too many attempts. Wait a minute, then try again.'],
    [412, { error: 'no_github_token', hint: 'Sign out and sign back in with GitHub' }, 'Sign out, then sign back in with GitHub.'],
    [400, { error: 'invalid_body', hint: "classification must be 'coding' or 'outreach'" }, 'Could not link this repo. Try again.'],
    [502, {}, 'Could not link this repo. Try again.'],
  ])('preview %i %j shows "%s"', async (status, body, shown) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = vi.fn(async () => json(status, body)) as unknown as typeof fetch;
    toStep2();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(shown);
    expect(alert.textContent).not.toMatch(/HTTP|rate_limited|invalid_body|classification must/);
  });

  async function link(status: number, body: unknown) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(json(200, PREVIEW))
      .mockResolvedValueOnce(json(status, body)) as unknown as typeof fetch;
    toStep2();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByDisplayValue('# New');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Migrate/ }));
    return screen.findByRole('alert');
  }

  it('link: a plain-sentence hint still shows', async () => {
    const alert = await link(403, { error: 'no_push_access', hint: 'You need write access to this repository to link it.' });
    expect(alert.textContent).toBe('You need write access to this repository to link it.');
  });

  it('link: the app-not-installed refusal says so, with the install link, never the code', async () => {
    // The import line's approved sentence, without its "Import failed." prefix.
    expect(importErrorMessage('app_not_installed_on_org')).toBe(`Import failed. ${MIGRATE_TEXT.appNotInstalled}`);
    const alert = await link(412, {
      error: 'app_not_installed',
      install_url: 'https://github.com/apps/teamsync-app/installations/new',
    });
    expect(alert.textContent).toBe(
      'The TeamSync GitHub App is not installed for this repository. Install it and try again. ' +
        '(install: https://github.com/apps/teamsync-app/installations/new)',
    );
    expect(alert.textContent).not.toMatch(/app_not_installed|412/);
  });
});

describe('MigrateRepoWizard link refusals with their own sentence', () => {
  const json = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });

  it.each([
    [429, { error: 'rate_limited' }, 'Too many attempts. Wait a minute, then try again.'],
    [412, { error: 'no_github_token', hint: 'Sign out and sign back in with GitHub' }, 'Sign out, then sign back in with GitHub.'],
  ])('link %i %j shows "%s"', async (status, body, shown) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(json(200, PREVIEW))
      .mockResolvedValueOnce(json(status, body)) as unknown as typeof fetch;
    renderWizard();
    fireEvent.change(screen.getByLabelText('GitHub repository URL'), { target: { value: 'https://github.com/acme/widgets' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByDisplayValue('coding'));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByDisplayValue('# New');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Migrate/ }));
    expect((await screen.findByRole('alert')).textContent).toBe(shown);
  });
});
