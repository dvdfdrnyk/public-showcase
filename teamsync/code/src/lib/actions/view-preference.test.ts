import { describe, it, expect, vi, beforeEach } from 'vitest';

// vi.hoisted so the (hoisted) vi.mock factories can safely reference these.
// The 'use server' directive is a no-op under vitest (no Next compiler), so the
// action is just an async function whose deps we mock to assert its guard logic.
const mocks = vi.hoisted(() => ({
  getAuthedUser: vi.fn(),
  updateOne: vi.fn(),
  connectDB: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getAuthedUser: mocks.getAuthedUser }));
vi.mock('@/lib/db', () => ({ connectDB: mocks.connectDB }));
vi.mock('@/models', () => ({ Account: { updateOne: mocks.updateOne } }));

describe('setViewPreference (E-02 Server Action)', () => {
  beforeEach(() => {
    mocks.getAuthedUser.mockReset();
    mocks.updateOne.mockReset();
    mocks.connectDB.mockReset();
  });

  it('persists a valid mode to the authed user', async () => {
    mocks.getAuthedUser.mockResolvedValue({ _id: 'u1' });
    const { setViewPreference } = await import('./view-preference');
    await setViewPreference('table');
    expect(mocks.updateOne).toHaveBeenCalledWith(
      { _id: 'u1' },
      { $set: { view_preference: 'table' } },
    );
  });

  it('is a no-op for an invalid mode (never touches the DB)', async () => {
    mocks.getAuthedUser.mockResolvedValue({ _id: 'u1' });
    const { setViewPreference } = await import('./view-preference');
    // @ts-expect-error — exercising the runtime guard against a bad value
    await setViewPreference('carousel');
    expect(mocks.updateOne).not.toHaveBeenCalled();
  });

  it('is a no-op when unauthenticated', async () => {
    mocks.getAuthedUser.mockResolvedValue(null);
    const { setViewPreference } = await import('./view-preference');
    await setViewPreference('list');
    expect(mocks.updateOne).not.toHaveBeenCalled();
  });
});
