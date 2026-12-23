// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CronStatusPanel from './CronStatusPanel';

const samplePayload = {
  instanceId: 'instance-A',
  leaseHolder: 'instance-A',
  leaseExpiresAt: new Date('2026-05-25T12:00:00Z').toISOString(),
  crons: [
    {
      name: 'auto-detect',
      scheduledCron: '23:00',
      lastFired: { at: new Date('2026-05-25T03:00:00Z').toISOString(), success: true },
      recentHistory: [
        {
          at: new Date('2026-05-25T03:00:00Z').toISOString(),
          success: true,
          dry_run: false,
          manually_triggered: false,
        },
      ],
    },
    {
      name: 'morning-digest',
      scheduledCron: '09:00',
      lastFired: null,
      recentHistory: [],
    },
    {
      name: 'reset-today',
      scheduledCron: '00:00',
      lastFired: null,
      recentHistory: [],
    },
  ],
};

describe('CronStatusPanel (Plan 15-07 — D-08)', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let confirmSpy: ReturnType<typeof vi.spyOn>;
  let alertSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => samplePayload,
    });
    vi.stubGlobal('fetch', fetchMock);
    confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    confirmSpy.mockRestore();
    alertSpy.mockRestore();
    vi.clearAllMocks();
  });

  it('renders Loading on mount', () => {
    render(<CronStatusPanel />);
    expect(screen.getByText(/Loading cron status/i)).toBeDefined();
  });

  it('fetches /api/admin/cron-status on mount', async () => {
    render(<CronStatusPanel />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/cron-status');
  });

  it('renders 3 cron rows after data loads', async () => {
    render(<CronStatusPanel />);
    await waitFor(() => screen.getByText('auto-detect'));
    expect(screen.getByText('auto-detect')).toBeDefined();
    expect(screen.getByText('morning-digest')).toBeDefined();
    expect(screen.getByText('reset-today')).toBeDefined();
  });

  it('shows error message on fetch failure', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) });
    render(<CronStatusPanel />);
    await waitFor(() => screen.getByText(/Error:/i));
    expect(screen.getByText(/Error:/i)).toBeDefined();
    // Never the status (David, 2026-12-20).
    expect(screen.getByText(/Error:/i).textContent).toContain('Failed to load.');
    expect(screen.getByText(/Error:/i).textContent).not.toMatch(/500/);
  });

  it('clicking Dry Run shows confirm modal with dry-run language', async () => {
    render(<CronStatusPanel />);
    await waitFor(() => screen.getByText('auto-detect'));
    const dryRunButtons = screen.getAllByText(/Dry Run/i);
    fireEvent.click(dryRunButtons[0]);
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringMatching(/dry-run/i));
  });

  it('clicking Fire Now shows stronger confirm modal', async () => {
    render(<CronStatusPanel />);
    await waitFor(() => screen.getByText('auto-detect'));
    const fireButtons = screen.getAllByText(/Fire Now/i);
    fireEvent.click(fireButtons[0]);
    expect(confirmSpy).toHaveBeenCalledWith(
      expect.stringMatching(/WILL trigger external side effects/i),
    );
  });

  it('declining the confirm cancels the trigger', async () => {
    confirmSpy.mockReturnValue(false);
    render(<CronStatusPanel />);
    await waitFor(() => screen.getByText('auto-detect'));
    const fireButtons = screen.getAllByText(/Fire Now/i);
    fireEvent.click(fireButtons[0]);
    // No POST to /api/admin/cron-fire
    const cronFireCalls = fetchMock.mock.calls.filter((args) =>
      String(args[0]).includes('/api/admin/cron-fire'),
    );
    expect(cronFireCalls.length).toBe(0);
  });

  it('accepting the confirm POSTs to /api/admin/cron-fire', async () => {
    fetchMock.mockImplementation(async (url: string, _init?: RequestInit) => {
      if (url === '/api/admin/cron-fire') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, duration_ms: 42 }),
        };
      }
      return { ok: true, status: 200, json: async () => samplePayload };
    });
    render(<CronStatusPanel />);
    await waitFor(() => screen.getByText('auto-detect'));
    const dryRunButtons = screen.getAllByText(/Dry Run/i);
    fireEvent.click(dryRunButtons[0]);
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some((args) => String(args[0]).includes('/api/admin/cron-fire')),
      ).toBe(true),
    );
    const fireCall = fetchMock.mock.calls.find((args) =>
      String(args[0]).includes('/api/admin/cron-fire'),
    );
    expect(fireCall?.[1].method).toBe('POST');
    const body = JSON.parse(fireCall![1].body);
    expect(body).toEqual({ cron: 'auto-detect', dry_run: true });
  });

  it('View History toggle expands the row history', async () => {
    render(<CronStatusPanel />);
    await waitFor(() => screen.getByText('auto-detect'));
    const viewButtons = screen.getAllByText(/View History/i);
    fireEvent.click(viewButtons[0]);
    // After expand, the "Hide History" button replaces it
    expect(screen.getAllByText(/Hide History/i).length).toBeGreaterThan(0);
  });

  it('shows lease-holder warning banner when instance is NOT the lease holder', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ...samplePayload,
        instanceId: 'instance-A',
        leaseHolder: 'instance-B',
      }),
    });
    render(<CronStatusPanel />);
    await waitFor(() => screen.getByText(/NOT currently the lease holder/i));
    expect(screen.getByText(/NOT currently the lease holder/i)).toBeDefined();
  });

  it('does NOT show warning when this instance IS the lease holder', async () => {
    render(<CronStatusPanel />);
    await waitFor(() => screen.getByText('auto-detect'));
    expect(screen.queryByText(/NOT currently the lease holder/i)).toBeNull();
  });
});
