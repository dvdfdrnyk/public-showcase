// Chart Stage 2 (S2-6) — account-keyed live-sim lifecycle helpers.
//
// Validates that startLiveSim / stopLiveSim / setLiveSimSpeed call apiPostRoot
// with the verbatim /dev/sim-live/* paths + the { userId, speed } payload shape
// the backend (S2-1/S2-4 dev endpoints) expects.

import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./client.js', () => ({
  apiPostRoot: vi.fn(),
}));

import { apiPostRoot } from './client.js';
import { startLiveSim, stopLiveSim, setLiveSimSpeed } from './liveSim.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('liveSim client', () => {
  it('startLiveSim posts userId + speed to /dev/sim-live/start', async () => {
    apiPostRoot.mockResolvedValue({ userId: 'u1', sessionId: 's1', speed: 50 });
    const res = await startLiveSim('u1', 50);
    expect(apiPostRoot).toHaveBeenCalledWith('/dev/sim-live/start', { userId: 'u1', speed: 50 });
    expect(res).toEqual({ userId: 'u1', sessionId: 's1', speed: 50 });
  });

  it('stopLiveSim posts userId to /dev/sim-live/stop', async () => {
    apiPostRoot.mockResolvedValue({ userId: 'u1', stopped: true });
    const res = await stopLiveSim('u1');
    expect(apiPostRoot).toHaveBeenCalledWith('/dev/sim-live/stop', { userId: 'u1' });
    expect(res).toEqual({ userId: 'u1', stopped: true });
  });

  it('setLiveSimSpeed posts userId + speed to /dev/sim-live/speed', async () => {
    apiPostRoot.mockResolvedValue({ userId: 'u1', changed: true, speed: 100 });
    const res = await setLiveSimSpeed('u1', 100);
    expect(apiPostRoot).toHaveBeenCalledWith('/dev/sim-live/speed', { userId: 'u1', speed: 100 });
    expect(res).toEqual({ userId: 'u1', changed: true, speed: 100 });
  });

  it('propagates apiPostRoot rejections (e.g. a denied-account 400)', async () => {
    apiPostRoot.mockRejectedValue(new Error('account denied'));
    await expect(startLiveSim('demo-ineligible', 10)).rejects.toThrow('account denied');
  });
});
