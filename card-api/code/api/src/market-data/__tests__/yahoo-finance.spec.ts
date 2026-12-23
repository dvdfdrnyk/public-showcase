// Unit coverage for the Yahoo fetch hardening (2026-06-16 market-data bug fix):
//   - toYahooSymbol(): share-class dot → dash normalization (BRK.B → BRK-B), which
//     a live probe confirmed is the difference between a 404 and a real price.
//   - fetchChart(): normalizes the URL, retries ONE transient blip, never retries 404.
// Public market data only — no PII, no DB, no live network (fetch is mocked).

import {
  YahooFinanceService,
  toYahooSymbol,
  YahooUpstreamError,
} from '../yahoo-finance.service';

describe('toYahooSymbol', () => {
  it('maps share-class dots to dashes (Yahoo convention)', () => {
    expect(toYahooSymbol('BRK.B')).toBe('BRK-B');
    expect(toYahooSymbol('bf.b')).toBe('BF-B');
    expect(toYahooSymbol('HEI.A')).toBe('HEI-A');
  });

  it('trims + uppercases', () => {
    expect(toYahooSymbol('  msft ')).toBe('MSFT');
  });

  it('leaves index symbols and plain/already-dashed tickers untouched', () => {
    expect(toYahooSymbol('^IRX')).toBe('^IRX');
    expect(toYahooSymbol('AAPL')).toBe('AAPL');
    expect(toYahooSymbol('BRK-B')).toBe('BRK-B');
  });
});

describe('YahooFinanceService.fetchChart', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  const okBody = { chart: { result: [{ meta: { regularMarketPrice: 1 } }] } };

  it('requests the normalized (dash) symbol for a class share', async () => {
    const fetchMock = jest.fn(async (..._args: unknown[]) => ({
      ok: true,
      status: 200,
      json: async () => okBody,
    }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await new YahooFinanceService().fetchChart('BRK.B', '1y');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('/BRK-B?');
    expect(url).not.toContain('BRK.B');
  });

  it('retries once on a transient 500, then succeeds', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => okBody });
    global.fetch = fetchMock as unknown as typeof fetch;

    const res = await new YahooFinanceService().fetchChart('AAPL');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.chart?.result?.length).toBe(1);
  });

  it('does NOT retry a 404 — a genuine "no such symbol" surfaces immediately', async () => {
    const fetchMock = jest.fn(async () => ({
      ok: false,
      status: 404,
      json: async () => ({}),
    }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      new YahooFinanceService().fetchChart('NOPE'),
    ).rejects.toBeInstanceOf(YahooUpstreamError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
