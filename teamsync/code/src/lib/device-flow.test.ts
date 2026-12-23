import { describe, it, expect, vi } from 'vitest';
import {
  classifyPollResponse,
  requestDeviceCode,
  pollForToken,
  refreshAccessToken,
  type TransportResponse,
} from './device-flow';

describe('classifyPollResponse — every GitHub device-flow response state', () => {
  it('success — access_token present', () => {
    const c = classifyPollResponse({
      status: 200,
      json: {
        access_token: 'ghu_x',
        token_type: 'bearer',
        expires_in: 28800,
        refresh_token: 'ghr_y',
        refresh_token_expires_in: 15897600,
      },
    });
    expect(c.state).toBe('success');
    expect(c.token?.access_token).toBe('ghu_x');
    expect(c.token?.refresh_token).toBe('ghr_y');
  });

  it('pending — authorization_pending', () => {
    const c = classifyPollResponse({ status: 200, json: { error: 'authorization_pending' } });
    expect(c.state).toBe('pending');
  });

  it('slow_down — carries the advised interval', () => {
    const c = classifyPollResponse({ status: 200, json: { error: 'slow_down', interval: 10 } });
    expect(c.state).toBe('slow_down');
    expect(c.interval).toBe(10);
  });

  it('denied — access_denied', () => {
    const c = classifyPollResponse({ status: 200, json: { error: 'access_denied' } });
    expect(c.state).toBe('denied');
  });

  it('expired — expired_token', () => {
    const c = classifyPollResponse({ status: 200, json: { error: 'expired_token' } });
    expect(c.state).toBe('expired');
  });

  it('error — no json / no error field (transport failure)', () => {
    expect(classifyPollResponse(null).state).toBe('error');
    expect(classifyPollResponse({ status: 500, json: {} }).state).toBe('error');
  });

  it('error — any other GitHub error payload', () => {
    const c = classifyPollResponse({
      status: 400,
      json: { error: 'incorrect_device_code', error_description: 'bad code' },
    });
    expect(c.state).toBe('error');
    expect(c.error).toBe('incorrect_device_code');
    expect(c.error_description).toBe('bad code');
  });
});

describe('requestDeviceCode', () => {
  it('returns the parsed device/user code pair via the injected transport (deps.post)', async () => {
    const post = vi.fn<(path: string, params: Record<string, string>) => Promise<TransportResponse>>(
      async () => ({
        status: 200,
        json: {
          device_code: 'dc123',
          user_code: 'ABCD-1234',
          verification_uri: 'https://github.com/login/device',
          expires_in: 900,
          interval: 5,
        },
      }),
    );
    const res = await requestDeviceCode('client-abc', { post });
    expect(res.device_code).toBe('dc123');
    expect(res.user_code).toBe('ABCD-1234');
    expect(res.interval).toBe(5);
    expect(post).toHaveBeenCalledWith('/login/device/code', { client_id: 'client-abc' });
  });

  it('throws on a GitHub error payload', async () => {
    const post = vi.fn(async () => ({ status: 200, json: { error: 'invalid_client' } }) as TransportResponse);
    await expect(requestDeviceCode('bad-client', { post })).rejects.toThrow(/invalid_client/);
  });

  it('throws on a non-2xx / unparseable response', async () => {
    const post = vi.fn(async () => ({ status: 500, json: null }) as TransportResponse);
    await expect(requestDeviceCode('client-abc', { post })).rejects.toThrow(/failed/);
  });

  it("surfaces GitHub's error reason even on a non-2xx status (device_flow_disabled on 400)", async () => {
    const post = vi.fn(
      async () =>
        ({
          status: 400,
          json: {
            error: 'device_flow_disabled',
            error_description: 'Device Flow must be explicitly enabled for this App',
          },
        }) as TransportResponse,
    );
    await expect(requestDeviceCode('client-abc', { post })).rejects.toThrow(/device_flow_disabled/);
    await expect(requestDeviceCode('client-abc', { post })).rejects.toThrow(
      /Device Flow must be explicitly enabled for this App/,
    );
  });
});

describe('pollForToken — offline via injected deps.post/deps.sleep/deps.now', () => {
  it('happy path: pending twice then success', async () => {
    let call = 0;
    const post = vi.fn<() => Promise<TransportResponse>>(async () => {
      call += 1;
      if (call < 3) return { status: 200, json: { error: 'authorization_pending' } };
      return {
        status: 200,
        json: { access_token: 'ghu_final', token_type: 'bearer', refresh_token: 'ghr_final' },
      };
    });
    const sleep = vi.fn(async () => {});
    const now = () => 0;

    const token = await pollForToken('client-abc', 'devcode', {
      post,
      sleep,
      now,
      interval: 5,
      expiresIn: 900,
    });

    expect(token.access_token).toBe('ghu_final');
    expect(post).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(3);
  });

  it('bumps the poll interval by 5s on slow_down', async () => {
    let call = 0;
    const post = vi.fn<() => Promise<TransportResponse>>(async () => {
      call += 1;
      if (call === 1) return { status: 200, json: { error: 'slow_down', interval: 8 } };
      return { status: 200, json: { access_token: 'ghu_ok', token_type: 'bearer' } };
    });
    const sleepCalls: number[] = [];
    const sleep = vi.fn(async (ms: number) => {
      sleepCalls.push(ms);
    });
    const now = () => 0;

    await pollForToken('client-abc', 'devcode', { post, sleep, now, interval: 5, expiresIn: 900 });

    expect(sleepCalls[0]).toBe(5000); // first wait at the initial 5s interval
    expect(sleepCalls[1]).toBe(10000); // bumped: max(interval(5)+5, advised(8)) = max(10,8) = 10s
  });

  it('throws immediately once the expiry deadline has already elapsed (expiry-path, fully offline)', async () => {
    const post = vi.fn();
    const sleep = vi.fn();
    const now = () => 0;

    // expiresIn: 0 => deadline === now() at call time => the very first
    // deadline check trips before any network call or sleep happens.
    await expect(
      pollForToken('client-abc', 'devcode', { post, sleep, now, interval: 5, expiresIn: 0 }),
    ).rejects.toThrow(/expired/);
    expect(post).not.toHaveBeenCalled();
  });

  it('throws when GitHub itself reports expired_token', async () => {
    const post = vi.fn(async () => ({ status: 200, json: { error: 'expired_token' } }) as TransportResponse);
    const sleep = vi.fn(async () => {});
    const now = () => 0;
    await expect(
      pollForToken('client-abc', 'devcode', { post, sleep, now, interval: 5, expiresIn: 900 }),
    ).rejects.toThrow(/expired/);
  });

  it('throws when the user denies authorization', async () => {
    const post = vi.fn(async () => ({ status: 200, json: { error: 'access_denied' } }) as TransportResponse);
    const sleep = vi.fn(async () => {});
    const now = () => 0;
    await expect(
      pollForToken('client-abc', 'devcode', { post, sleep, now, interval: 5, expiresIn: 900 }),
    ).rejects.toThrow(/denied/);
  });

  it('throws on an unrecoverable error payload', async () => {
    const post = vi.fn(
      async () => ({ status: 400, json: { error: 'incorrect_device_code' } }) as TransportResponse,
    );
    const sleep = vi.fn(async () => {});
    const now = () => 0;
    await expect(
      pollForToken('client-abc', 'devcode', { post, sleep, now, interval: 5, expiresIn: 900 }),
    ).rejects.toThrow(/incorrect_device_code/);
  });
});

describe('refreshAccessToken', () => {
  it('returns the rotated token bundle', async () => {
    const post = vi.fn(
      async () =>
        ({
          status: 200,
          json: { access_token: 'ghu_new', refresh_token: 'ghr_new', token_type: 'bearer' },
        }) as TransportResponse,
    );
    const res = await refreshAccessToken('client-abc', 'ghr_old', { post });
    expect(res.access_token).toBe('ghu_new');
    expect(res.refresh_token).toBe('ghr_new');
  });

  it('throws on a GitHub error payload', async () => {
    const post = vi.fn(
      async () => ({ status: 200, json: { error: 'bad_refresh_token' } }) as TransportResponse,
    );
    await expect(refreshAccessToken('client-abc', 'ghr_old', { post })).rejects.toThrow(
      /bad_refresh_token/,
    );
  });
});
