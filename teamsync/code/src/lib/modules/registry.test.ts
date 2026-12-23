/**
 * Phase 18 (PC-04) Plan 18-06 follow-up — `lib/modules/registry.ts` unit tests.
 *
 * The registry.ts header references this file as the guard against curated-
 * manifest drift ("registry.test.ts Test 2 guards against a typo'd curated
 * manifest by re-serializing + re-parsing each one"). It was never created, so
 * registry correctness was enforced only by TypeScript typing + indirect
 * install/content coverage. This file closes that gap (v2.1 todo
 * 2026-05-26-v21-module-registry-test-coverage).
 *
 * Coverage:
 *   - Tests 1-2 (first-party catalog): both FIRST_PARTY_MODULES entries resolve
 *     to `org.example.guides` / `org.example.resources`, each pointing at the
 *     canonical single repo (`example-org/teamsync-modules`) `guides/`+`resources/`
 *     sub-folders with only the auto-grantable `read.repos` scope (MODULE-09 /
 *     OD-1).
 *   - Test 3 (drift guard): each curated manifest round-trips cleanly through
 *     parseManifest after YAML re-serialization — a typo'd curated manifest
 *     would surface as a parse error here.
 *   - Test 4 (paste-URL happy path): resolvePasteUrlManifest decodes a base64
 *     Contents-API blob through parseManifest into a typed manifest, with the
 *     GitHub call constructed via makeGitHubClient INSIDE withFreshToken (LM8).
 *   - Test 5 (malformed-manifest rejection): a base64 blob containing a schema-
 *     invalid manifest returns { manifest: null, errors } rather than installing.
 *   - Test 6 (non-file rejection): a directory / non-file Contents-API response
 *     is rejected without ever reaching parseManifest.
 *
 * Mocks mirror notifications.test.ts (the canonical LM8 GitHub-call harness):
 * withFreshToken + makeGitHubClient + encryptToken are stubbed at the module
 * boundary so no live token/Octokit is needed.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import YAML from 'yaml';

const { mockRequest, mockMakeGitHubClient, mockWithFreshToken } = vi.hoisted(() => {
  const mockRequest = vi.fn();
  const mockMakeGitHubClient = vi.fn(() => ({ request: mockRequest }));
  const mockWithFreshToken = vi.fn(
    async (_account: unknown, op: (token: string) => Promise<unknown>) => op('test-token'),
  );
  return { mockRequest, mockMakeGitHubClient, mockWithFreshToken };
});

vi.mock('@/lib/github/client', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/github/client')>('@/lib/github/client');
  return { ...actual, makeGitHubClient: mockMakeGitHubClient };
});
vi.mock('@/lib/github-app', () => ({ withFreshToken: mockWithFreshToken }));
vi.mock('@/lib/encryption', () => ({
  encryptToken: vi.fn((s: string) => `enc:${s}`),
  decryptToken: vi.fn((s: string) => s),
}));

import {
  CANONICAL_MODULE_REPO,
  FIRST_PARTY_MODULES,
  resolvePasteUrlManifest,
} from './registry';
import { parseManifest, type ModuleManifest } from './manifest';
import type { AccountDocument } from '@/models/Account';

const makeAccount = (id: string) =>
  ({
    _id: id,
    github_oauth_token_enc: 'enc:tok',
    github_oauth_refresh_token_enc: 'enc:r',
  }) as unknown as AccountDocument;

/** Encode a string as a base64 GitHub Contents-API file blob. */
const fileBlob = (raw: string) => ({
  data: { type: 'file', encoding: 'base64', content: Buffer.from(raw, 'utf8').toString('base64') },
});

beforeEach(() => {
  mockRequest.mockReset();
  mockMakeGitHubClient.mockClear();
  mockWithFreshToken.mockClear();
});

describe('FIRST_PARTY_MODULES catalog', () => {
  it('Test 1: the Guides entry resolves to org.example.guides over the canonical guides/ sub-folder', () => {
    const guides = FIRST_PARTY_MODULES.find((m) => m.id === 'org.example.guides');
    expect(guides).toBeDefined();
    expect(guides?.first_party).toBe(true);
    expect(guides?.manifest.id).toBe('org.example.guides');
    expect(guides?.manifest.module_type).toBe('content');
    expect(guides?.manifest.content_source).toEqual({ repo: CANONICAL_MODULE_REPO, path: 'guides' });
    // Only the non-sensitive, auto-grantable read scope (MODULE-09 / OD-1).
    expect(guides?.manifest.permissions).toEqual(['read.repos']);
    expect(guides?.manifest.navbar.label).toBe('Guides');
  });

  it('Test 2: the Resources entry resolves to org.example.resources over the canonical resources/ sub-folder', () => {
    const resources = FIRST_PARTY_MODULES.find((m) => m.id === 'org.example.resources');
    expect(resources).toBeDefined();
    expect(resources?.first_party).toBe(true);
    expect(resources?.manifest.id).toBe('org.example.resources');
    expect(resources?.manifest.content_source).toEqual({ repo: CANONICAL_MODULE_REPO, path: 'resources' });
    expect(resources?.manifest.permissions).toEqual(['read.repos']);
    expect(resources?.manifest.navbar.label).toBe('Resources');
  });

  it('Test 3: every curated manifest round-trips cleanly through parseManifest (drift guard)', () => {
    expect(FIRST_PARTY_MODULES.length).toBeGreaterThan(0);
    for (const mod of FIRST_PARTY_MODULES) {
      // Re-serialize the embedded manifest to YAML, then re-parse it — a typo'd
      // curated manifest (bad id/version/module_type/path) surfaces here.
      const { manifest, errors } = parseManifest(YAML.stringify(mod.manifest));
      expect(errors).toEqual([]);
      expect(manifest).not.toBeNull();
      expect(manifest?.id).toBe(mod.id);
    }
  });
});

describe('resolvePasteUrlManifest', () => {
  const VALID_MANIFEST = `
id: org.example.notes
version: 1.2.3
name: Notes
description: A third-party paste-URL module.
module_type: content
content_source:
  repo: example/notes-module
  path: docs
entry_point: index.md
permissions:
  - read.repos
navbar:
  label: Notes
`;

  it('Test 4: happy path — decodes the Contents-API blob through parseManifest into a typed manifest', async () => {
    mockRequest.mockResolvedValueOnce(fileBlob(VALID_MANIFEST));

    const { manifest, errors } = await resolvePasteUrlManifest({
      account: makeAccount('acct-1'),
      owner: 'example',
      name: 'notes-module',
    });

    expect(errors).toEqual([]);
    expect(manifest).not.toBeNull();
    const m = manifest as ModuleManifest;
    expect(m.id).toBe('org.example.notes');
    expect(m.version).toBe('1.2.3');
    expect(m.content_source).toEqual({ repo: 'example/notes-module', path: 'docs' });

    // LM8: the GitHub call is constructed via makeGitHubClient INSIDE
    // withFreshToken, and defaults to fetching module.yml.
    expect(mockWithFreshToken).toHaveBeenCalledTimes(1);
    expect(mockMakeGitHubClient).toHaveBeenCalledTimes(1);
    expect(mockRequest).toHaveBeenCalledWith(
      'GET /repos/{owner}/{repo}/contents/{path}',
      { owner: 'example', repo: 'notes-module', path: 'module.yml' },
    );
  });

  it('Test 5: a malformed (schema-invalid) manifest returns { manifest: null, errors } rather than installing', async () => {
    // module_type: code is rejected in v2.1.2 (T-18-03) — a malicious/typo'd
    // paste-URL manifest must NOT yield an installable manifest.
    const MALFORMED = VALID_MANIFEST.replace('module_type: content', 'module_type: code');
    mockRequest.mockResolvedValueOnce(fileBlob(MALFORMED));

    const { manifest, errors } = await resolvePasteUrlManifest({
      account: makeAccount('acct-2'),
      owner: 'example',
      name: 'evil-module',
    });

    expect(manifest).toBeNull();
    expect(errors.length).toBeGreaterThan(0);
  });

  it('Test 6: a non-file Contents-API response is rejected without reaching parseManifest', async () => {
    // A directory listing comes back as an array — registry.ts must reject it.
    mockRequest.mockResolvedValueOnce({ data: [{ type: 'dir' }] });

    const { manifest, errors } = await resolvePasteUrlManifest({
      account: makeAccount('acct-3'),
      owner: 'example',
      name: 'dir-not-file',
    });

    expect(manifest).toBeNull();
    expect(errors.length).toBeGreaterThan(0);
  });
});
