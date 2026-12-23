// The RoleGate's devops probe must call a devops-only route. It used to call
// the public /dev/roster, so a cardholder token, or no token, passed the gate.

import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./client.js', () => ({
  apiGet: vi.fn(),
  apiGetRoot: vi.fn(),
}));

import { apiGet, apiGetRoot } from './client.js';
import { probeDevops } from './devopsProbe.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('probeDevops', () => {
  it('probes the devops-only /api/portfolios route, never a public dev route', async () => {
    apiGet.mockResolvedValue([]);
    await expect(probeDevops()).resolves.toBe('devops');
    expect(apiGet).toHaveBeenCalledWith('/portfolios');
    expect(apiGetRoot).not.toHaveBeenCalled();
  });

  it('denies a cardholder token (403) and a missing one (401)', async () => {
    apiGet.mockRejectedValueOnce(Object.assign(new Error('forbidden'), { status: 403 }));
    await expect(probeDevops()).resolves.toBe('denied');
    apiGet.mockRejectedValueOnce(Object.assign(new Error('unauthorized'), { status: 401 }));
    await expect(probeDevops()).resolves.toBe('denied');
  });

  it('reports an unreachable API separately from a denial', async () => {
    apiGet.mockRejectedValue(Object.assign(new Error('Network error'), { status: 0 }));
    await expect(probeDevops()).resolves.toBe('unreachable');
  });

  it('denies an unexpected response shape', async () => {
    apiGet.mockResolvedValue({ not: 'a list' });
    await expect(probeDevops()).resolves.toBe('denied');
  });
});
