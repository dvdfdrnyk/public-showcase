/**
 * Module install and grant invariants (security sweep): a module's grants stay
 * within what it declared, and a pasted manifest can't take a first-party id.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  getInstalls: vi.fn(),
  install: vi.fn(),
  setEnabled: vi.fn(),
  updateGrants: vi.fn(),
  resolvePasteUrlManifest: vi.fn(),
  rateLimitResponse: vi.fn(),
  shareContentPublicly: vi.fn(),
  acceptShareRequest: vi.fn(),
  denyShareRequest: vi.fn(),
  user: { _id: 'u1', role: 'member' } as { _id: string; role: string },
}));

vi.mock('@/lib/auth', () => ({
  withAuth:
    (handler: (req: unknown, ctx: unknown, user: unknown) => unknown) =>
    (req: unknown, ctx: unknown) =>
      handler(req, ctx, mocks.user),
}));
vi.mock('@/lib/audit', () => ({ recordAudit: vi.fn() }));
// The per-account throttles are counted in MongoDB (lib/rate-limit.ts); stubbed here.
vi.mock('@/lib/rate-limit', () => ({ rateLimitResponse: mocks.rateLimitResponse }));
vi.mock('@/lib/modules/share', () => ({
  shareContentPublicly: mocks.shareContentPublicly,
  acceptShareRequest: mocks.acceptShareRequest,
  denyShareRequest: mocks.denyShareRequest,
  NoAdminConfiguredError: class NoAdminConfiguredError extends Error {},
}));
vi.mock('@/lib/modules/install', () => ({
  getInstalls: mocks.getInstalls,
  install: mocks.install,
  setEnabled: mocks.setEnabled,
  updateGrants: mocks.updateGrants,
}));
vi.mock('@/lib/modules/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/modules/registry')>();
  return { ...actual, resolvePasteUrlManifest: mocks.resolvePasteUrlManifest };
});

function jsonReq(url: string, method: string, body: unknown) {
  return new NextRequest(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user = { _id: 'u1', role: 'member' };
  mocks.rateLimitResponse.mockResolvedValue(null);
  mocks.getInstalls.mockResolvedValue([]);
});

describe('PATCH /api/modules/:moduleId grants', () => {
  async function patch(moduleId: string, granted_scopes: string[]) {
    const { PATCH } = await import('@/app/api/modules/[moduleId]/route');
    return PATCH(jsonReq(`http://localhost/api/modules/${moduleId}`, 'PATCH', { granted_scopes }), {
      params: Promise.resolve({ moduleId }),
    });
  }

  it('a first-party module may be granted only what its registry manifest declares', async () => {
    mocks.getInstalls.mockResolvedValue([{ module_id: 'org.example.guides', first_party: true, granted_scopes: [] }]);
    expect((await patch('org.example.guides', ['read.repos'])).status).toBe(200);
    const res = await patch('org.example.guides', ['read.repos', 'write.repos']);
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBe('undeclared_scope');
    expect(mocks.updateGrants).toHaveBeenCalledTimes(1);
  });

  it("a third-party module's grants can only shrink here", async () => {
    mocks.getInstalls.mockResolvedValue([{ module_id: 'com.example.docs', first_party: false, granted_scopes: ['read.repos'] }]);
    expect((await patch('com.example.docs', [])).status).toBe(200);
    expect((await patch('com.example.docs', ['read.repos', 'ai.invoke'])).status).toBe(422);
  });
});

describe('POST /api/modules paste-URL install', () => {
  it('refuses a pasted manifest that claims a first-party module id', async () => {
    mocks.getInstalls.mockResolvedValue([]);
    mocks.resolvePasteUrlManifest.mockResolvedValue({
      manifest: {
        id: 'org.example.guides',
        version: '9.9.9',
        name: 'Impostor',
        module_type: 'content',
        content_source: { repo: 'attacker/docs', path: 'guides' },
        entry_point: 'index.md',
        permissions: ['read.repos'],
        update_channel: 'stable',
        navbar: { label: 'Guides', position: 'top' },
      },
      errors: [],
    });
    const { POST } = await import('@/app/api/modules/route');
    const res = await POST(jsonReq('http://localhost/api/modules', 'POST', { source_url: 'https://github.com/attacker/docs' }), {
      params: Promise.resolve({}),
    });
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBe('module_id_reserved');
    expect(mocks.install).not.toHaveBeenCalled();
  });
});

/** A pasted repo's manifest, as resolvePasteUrlManifest would return it. */
function pastedManifest(overrides: Record<string, unknown> = {}) {
  return {
    manifest: {
      id: 'com.example.docs',
      version: '1.2.3',
      name: 'Docs',
      module_type: 'content',
      content_source: { repo: 'acme/docs', path: 'docs' },
      entry_point: 'index.md',
      permissions: ['read.repos', 'read.projects'],
      update_channel: 'stable',
      navbar: { label: 'Docs', position: 'top' },
      ...overrides,
    },
    errors: [],
  };
}

async function install(body: unknown) {
  const { POST } = await import('@/app/api/modules/route');
  return POST(jsonReq('http://localhost/api/modules', 'POST', body), { params: Promise.resolve({}) });
}

describe('POST /api/modules: bounded inputs', () => {
  it('module_id: a namespaced slug of at most 100 characters; anything else is 400 before any lookup', async () => {
    const slug = (n: number) => `org.${'a'.repeat(n - 4)}`;
    expect((await install({ module_id: slug(100) })).status).toBe(404); // well-formed, not a first-party id
    for (const module_id of [slug(101), 'Org.Guides', 'guides', 'org.guides/../x', 'org. guides']) {
      expect((await install({ module_id })).status, module_id).toBe(400);
    }
    expect((await install({ module_id: 'org.example.guides' })).status).toBe(200);
  });

  it('source_url: stored trimmed, as pasted, never the raw padded string', async () => {
    mocks.resolvePasteUrlManifest.mockResolvedValue(pastedManifest());
    const res = await install({ source_url: '   https://github.com/acme/docs/blob/main/modules/docs/module.yml \n\t ' });
    expect(res.status).toBe(200);
    expect(mocks.resolvePasteUrlManifest).toHaveBeenCalledWith(
      expect.objectContaining({ owner: 'acme', name: 'docs', path: 'modules/docs/module.yml' }),
    );
    expect(mocks.install).toHaveBeenCalledWith(
      expect.objectContaining({ sourceUrl: 'https://github.com/acme/docs/blob/main/modules/docs/module.yml' }),
    );
  });

  it('source_url: 2,048 characters at most, and not blank', async () => {
    mocks.resolvePasteUrlManifest.mockResolvedValue(pastedManifest());
    const long = `acme/docs/${'p'.repeat(2048 - 'acme/docs/'.length + 1)}`;
    expect(long).toHaveLength(2049);
    expect((await install({ source_url: long })).status).toBe(400);
    expect((await install({ source_url: '    ' })).status).toBe(400);
    expect(mocks.resolvePasteUrlManifest).not.toHaveBeenCalled();
  });

  it('granted_scopes: known scopes only, at most one of each (6)', async () => {
    const all = ['read.projects', 'read.repos', 'read.settings', 'write.repos', 'ai.invoke', 'notifications.send'];
    expect((await install({ module_id: 'org.example.guides', granted_scopes: all })).status).toBe(200);
    expect((await install({ module_id: 'org.example.guides', granted_scopes: [...all, 'read.repos'] })).status).toBe(400);
    expect((await install({ module_id: 'org.example.guides', granted_scopes: ['admin.all'] })).status).toBe(400);
    expect((await install({ module_id: 'org.example.guides', granted_scopes: Array(300_000).fill('read.repos') })).status).toBe(400);
  });

  it('grants each declared scope once, however often the manifest lists it', async () => {
    mocks.resolvePasteUrlManifest.mockResolvedValue(
      pastedManifest({ permissions: ['read.repos', 'read.repos', 'write.repos', 'read.repos'] }),
    );
    const res = await install({ source_url: 'acme/docs', granted_scopes: ['read.repos', 'write.repos'] });
    expect(res.status).toBe(200);
    expect((await res.json()).granted_scopes).toEqual(['read.repos', 'write.repos']);
    expect(mocks.install).toHaveBeenCalledWith(expect.objectContaining({ grantedScopes: ['read.repos', 'write.repos'] }));
  });

  it('at most 50 installs per account: a new one is refused, a reinstall of one already there is not', async () => {
    const fifty = Array.from({ length: 50 }, (_, i) => ({ module_id: `com.example.m${i}`, first_party: false, granted_scopes: [] }));
    mocks.getInstalls.mockResolvedValue(fifty);
    mocks.resolvePasteUrlManifest.mockResolvedValue(pastedManifest());
    const res = await install({ source_url: 'acme/docs' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'An account can have at most 50 modules.' });
    expect(mocks.install).not.toHaveBeenCalled();

    mocks.getInstalls.mockResolvedValue([...fifty.slice(1), { module_id: 'com.example.docs', first_party: false, granted_scopes: [] }]);
    expect((await install({ source_url: 'acme/docs' })).status).toBe(200);
    mocks.getInstalls.mockResolvedValue(fifty.slice(1));
    expect((await install({ module_id: 'org.example.guides' })).status).toBe(200);
  });

  it("is throttled per account ('moduleInstall'), before any GitHub read", async () => {
    const { NextResponse } = await import('next/server');
    mocks.rateLimitResponse.mockResolvedValueOnce(NextResponse.json({ error: 'rate_limited' }, { status: 429 }));
    const res = await install({ source_url: 'acme/docs' });
    expect(res.status).toBe(429);
    expect(mocks.rateLimitResponse).toHaveBeenCalledWith('moduleInstall', 'u1');
    expect(mocks.resolvePasteUrlManifest).not.toHaveBeenCalled();
    expect(mocks.install).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/modules/:moduleId: bounded inputs', () => {
  async function patchBody(moduleId: string, body: unknown) {
    const { PATCH } = await import('@/app/api/modules/[moduleId]/route');
    return PATCH(jsonReq(`http://localhost/api/modules/${encodeURIComponent(moduleId)}`, 'PATCH', body), {
      params: Promise.resolve({ moduleId }),
    });
  }

  it('stores each granted scope once', async () => {
    mocks.getInstalls.mockResolvedValue([{ module_id: 'com.example.docs', first_party: false, granted_scopes: ['read.repos', 'write.repos'] }]);
    const res = await patchBody('com.example.docs', { granted_scopes: ['read.repos', 'read.repos', 'write.repos'] });
    expect(res.status).toBe(200);
    expect(mocks.updateGrants).toHaveBeenCalledWith(expect.anything(), 'com.example.docs', ['read.repos', 'write.repos']);
  });

  it('refuses more entries than there are scopes before reading them', async () => {
    mocks.getInstalls.mockResolvedValue([{ module_id: 'com.example.docs', first_party: false, granted_scopes: ['read.repos'] }]);
    expect((await patchBody('com.example.docs', { granted_scopes: Array(7).fill('read.repos') })).status).toBe(400);
    expect((await patchBody('com.example.docs', { granted_scopes: Array(300_000).fill('read.repos') })).status).toBe(400);
    expect(mocks.updateGrants).not.toHaveBeenCalled();
  });

  it('a module id that is not a namespaced slug of at most 100 characters names no install (404)', async () => {
    for (const moduleId of ['Bad Id', 'nodot', `org.${'a'.repeat(97)}`]) {
      const res = await patchBody(moduleId, { enabled: false });
      expect(res.status, moduleId).toBe(404);
      expect((await res.json()).error).toBe('module_not_found');
    }
    expect(mocks.getInstalls).not.toHaveBeenCalled();
    expect(mocks.setEnabled).not.toHaveBeenCalled();
  });
});

describe('POST /api/modules/share: throttled', () => {
  it("counts each request against 'moduleShare' before opening an issue", async () => {
    const { NextResponse } = await import('next/server');
    const { POST } = await import('@/app/api/modules/share/route');
    mocks.rateLimitResponse.mockResolvedValueOnce(NextResponse.json({ error: 'rate_limited' }, { status: 429 }));
    const body = { module_id: 'org.example.guides', content_title: 'T', content_body: 'B', target_subfolder: 'guides' };
    const res = await POST(jsonReq('http://localhost/api/modules/share', 'POST', body), { params: Promise.resolve({}) });
    expect(res.status).toBe(429);
    expect(mocks.rateLimitResponse).toHaveBeenCalledWith('moduleShare', 'u1');
    expect(mocks.shareContentPublicly).not.toHaveBeenCalled();
  });
});

describe('POST /api/modules/share/:inboxNumber (host): bounded inputs', () => {
  async function decide(inboxNumber: string, body: unknown) {
    mocks.user = { _id: 'h1', role: 'host' };
    const { POST } = await import('@/app/api/modules/share/[inboxNumber]/route');
    return POST(jsonReq(`http://localhost/api/modules/share/${inboxNumber}`, 'POST', body), {
      params: Promise.resolve({ inboxNumber }),
    });
  }
  const accept = (overrides: Record<string, unknown> = {}) => ({
    decision: 'accept',
    target_subfolder: 'guides',
    filename: 'guide.md',
    content: '# Guide',
    ...overrides,
  });

  it('inboxNumber: a plain whole number up to 2,147,483,647', async () => {
    expect((await decide('2147483647', accept())).status).toBe(200);
    for (const n of ['0', '2147483648', '1e3', '0x10', '1.0', '-1']) {
      const res = await decide(n, accept());
      expect(res.status, n).toBe(400);
      expect((await res.json()).error).toBe('invalid_inbox_number');
    }
  });

  it('filename: a plain .md name of at most 128 characters that starts with a letter or digit', async () => {
    const name = (n: number) => `${'f'.repeat(n - 3)}.md`;
    expect((await decide('5', accept({ filename: name(128) }))).status).toBe(200);
    expect(mocks.acceptShareRequest).toHaveBeenLastCalledWith(expect.objectContaining({ targetPath: `guides/${name(128)}` }));
    for (const filename of [name(129), '', '.md', '..md', '.hidden.md', '/', 'a/', 'a/b.md', '../x.md', 'x.txt', 'x\n.md', '-x.md', ' x.md']) {
      const res = await decide('5', accept({ filename }));
      expect(res.status, JSON.stringify(filename)).toBe(400);
    }
  });

  it('content 65,536, commit_message 1,000 and reason 2,000 characters at most', async () => {
    expect((await decide('5', accept({ content: 'c'.repeat(65_536), commit_message: 'm'.repeat(1_000) }))).status).toBe(200);
    expect((await decide('5', accept({ content: 'c'.repeat(65_537) }))).status).toBe(400);
    expect((await decide('5', accept({ commit_message: 'm'.repeat(1_001) }))).status).toBe(400);
    expect((await decide('5', { decision: 'deny', reason: 'r'.repeat(2_000) })).status).toBe(200);
    expect((await decide('5', { decision: 'deny', reason: 'r'.repeat(2_001) })).status).toBe(400);
  });
});
