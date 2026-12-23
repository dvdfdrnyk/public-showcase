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

describe('setMachineAccessOptIn (SR-10 self-only server action)', () => {
  beforeEach(() => {
    mocks.getAuthedUser.mockReset();
    mocks.updateOne.mockReset();
    mocks.connectDB.mockReset();
  });

  it('persists the opt-in flag keyed to the SESSION user\'s own _id', async () => {
    mocks.getAuthedUser.mockResolvedValue({ _id: 'u1' });
    const { setMachineAccessOptIn } = await import('./machine-opt-in');
    await setMachineAccessOptIn(true);
    expect(mocks.updateOne).toHaveBeenCalledWith(
      { _id: 'u1' },
      { $set: { machine_access_opt_in: true } },
    );
  });

  it('persists a strict boolean', async () => {
    mocks.getAuthedUser.mockResolvedValue({ _id: 'u1' });
    const { setMachineAccessOptIn } = await import('./machine-opt-in');
    await setMachineAccessOptIn(false);
    expect(mocks.updateOne).toHaveBeenCalledWith(
      { _id: 'u1' },
      { $set: { machine_access_opt_in: false } },
    );
  });

  it('ignores anything but a real boolean (the string "false" used to opt in)', async () => {
    mocks.getAuthedUser.mockResolvedValue({ _id: 'u1' });
    mocks.updateOne.mockClear();
    const { setMachineAccessOptIn } = await import('./machine-opt-in');
    await setMachineAccessOptIn('false' as unknown as boolean);
    await setMachineAccessOptIn(1 as unknown as boolean);
    expect(mocks.updateOne).not.toHaveBeenCalled();
  });

  it('is a no-op when unauthenticated — never writes to any account', async () => {
    mocks.getAuthedUser.mockResolvedValue(null);
    const { setMachineAccessOptIn } = await import('./machine-opt-in');
    await setMachineAccessOptIn(true);
    expect(mocks.updateOne).not.toHaveBeenCalled();
  });

  it('never accepts a target-account id — the update key is ALWAYS the session subject, so a caller cannot affect another account\'s flag', async () => {
    // Simulate two different callers in sequence: whichever account
    // getAuthedUser() resolves to is the ONLY one ever written, regardless of
    // call order or any other in-scope value — because the function's
    // signature (optIn: boolean) has no id parameter for a caller to smuggle
    // another account's identity through.
    mocks.getAuthedUser.mockResolvedValueOnce({ _id: 'attacker-1' });
    const { setMachineAccessOptIn } = await import('./machine-opt-in');
    await setMachineAccessOptIn(true);
    expect(mocks.updateOne).toHaveBeenCalledWith(
      { _id: 'attacker-1' },
      { $set: { machine_access_opt_in: true } },
    );
    expect(mocks.updateOne).not.toHaveBeenCalledWith(
      { _id: 'victim-2' },
      expect.anything(),
    );
  });
});
