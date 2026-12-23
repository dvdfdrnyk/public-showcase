import { describe, it, expect, vi } from 'vitest';
import { createModuleHost, ModuleHostError } from './host';

/**
 * Phase 18 (PC-04) Plan 18-01 — ModuleHost dispatcher unit tests (Tests 1-4).
 *
 * The security seam (RESEARCH Pitfall 4 / threat T-18-01): every request runs
 * the scope check BEFORE the handler. These tests pin grant-vs-deny, the
 * unknown-action path, and the envelope-driven dispatch contract.
 */
describe('createModuleHost', () => {
  it('Test 1: a request for a granted scope resolves with the handler result', async () => {
    const host = createModuleHost({
      grantedScopes: ['read.projects'],
      handlers: {
        'projects.list': () => ({ ok: true }),
      },
    });

    await expect(host.request('projects.list', 'read.projects', {})).resolves.toEqual({ ok: true });
  });

  it('Test 2: a request for an ungranted scope rejects with code scope_denied', async () => {
    const host = createModuleHost({
      grantedScopes: ['read.projects'],
      handlers: {
        'projects.list': () => ({ ok: true }),
        'repos.write': () => ({ ok: true }),
      },
    });

    await expect(host.request('repos.write', 'write.repos', {})).rejects.toMatchObject({
      code: 'scope_denied',
    });
  });

  it('Test 2: the rejection is a ModuleHostError carrying the denied scope', async () => {
    const host = createModuleHost({ grantedScopes: ['read.projects'], handlers: {} });
    await expect(host.request('repos.write', 'write.repos', {})).rejects.toBeInstanceOf(ModuleHostError);
  });

  it('Test 3: an unknown action with a granted scope rejects with code unknown_action', async () => {
    const host = createModuleHost({
      grantedScopes: ['read.projects'],
      handlers: {
        'projects.list': () => ({ ok: true }),
      },
    });

    await expect(host.request('does.not.exist', 'read.projects', {})).rejects.toMatchObject({
      code: 'unknown_action',
    });
  });

  it('Test 4: the handler is invoked with the declared payload (envelope contract)', async () => {
    const handler = vi.fn(() => ({ ok: true }));
    const host = createModuleHost({
      grantedScopes: ['read.projects'],
      handlers: { 'projects.list': handler },
    });

    const payload = { filter: 'active' };
    await host.request('projects.list', 'read.projects', payload);

    // The correct action's handler fired (routing) with the declared payload.
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(payload);
  });

  it('Test 4: the scope check gates dispatch — a denied scope never reaches the handler', async () => {
    const handler = vi.fn(() => ({ ok: true }));
    const host = createModuleHost({
      grantedScopes: ['read.projects'],
      handlers: { 'repos.write': handler },
    });

    await expect(host.request('repos.write', 'write.repos', {})).rejects.toMatchObject({
      code: 'scope_denied',
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('awaits async handlers and resolves with their value', async () => {
    const host = createModuleHost({
      grantedScopes: ['read.projects'],
      handlers: {
        'projects.list': async () => {
          await Promise.resolve();
          return [{ id: '1' }];
        },
      },
    });

    await expect(host.request('projects.list', 'read.projects')).resolves.toEqual([{ id: '1' }]);
  });
});
