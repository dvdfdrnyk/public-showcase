// Seeds the local stack with demo data, then prints what to try.
//
// Run by the stack's one-shot `seed` service (see ../../docker-compose.yml):
//   1. POST /dev/seed-roster: four subscriber companies, one per path (full,
//      base at its key cap, standard with no keys, standard with a disabled
//      key), each with sandbox and live keys minted fresh.
//   2. A few underwriting calls through the public /v1 API, so the dashboard's
//      Reports and Usage pages have something in them.
// Every name, key and portfolio here is sample data.

const API = (process.env.API_BASE ?? 'http://localhost:8090').replace(/\/$/, '');
const DASHBOARD = process.env.DASHBOARD_URL ?? 'http://localhost:5180';

const usd = (n) =>
  Number(n ?? 0).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

async function call(method, path, { key, body } = {}) {
  // Keyed calls are paced: each key has a burst allowance of 3 calls per 2 seconds.
  if (key) await new Promise((r) => setTimeout(r, 700));
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 200)}`);
  return json;
}

const equity = (ticker, quantity, value, cost_basis, mic = 'XNAS') => ({
  ticker,
  quantity,
  value,
  cost_basis,
  type: 'equity',
  subtype: 'common stock',
  market_identifier_code: mic,
  is_cash_equivalent: false,
});

const nakedCall = {
  ticker: null,
  quantity: -100,
  value: -250,
  cost_basis: null,
  type: 'derivative',
  subtype: 'option',
  option_contract: {
    contract_type: 'call',
    expiration_date: '2027-06-18',
    strike_price: 200,
    underlying_security_ticker: 'AAPL',
  },
  market_identifier_code: 'XNAS',
  is_cash_equivalent: false,
};

function line(report) {
  if (!report) return 'no report';
  if (report.decision_status === 'denied') {
    return `denied (${(report.reason_codes ?? []).join(', ') || 'see report'})`;
  }
  const apr = report.apr_tier === 'connected_12pct' ? '12% APR, Plaid-verified' : '30% APR, self-reported';
  return `approved, credit line ${usd(report.credit_limit)}, ${apr}`;
}

async function main() {
  const seeded = await call('POST', '/dev/seed-roster');
  const key = (label) =>
    seeded.roster.flatMap((a) => a.keys).find((k) => k.label === label)?.full;

  // The dashboard's sign-in page lists each company by tier and account id.
  const signIn = { base: 'Base (1 key)', standard: 'Standard (5 keys)', full: 'Full (23 keys)' };
  console.log('\nSubscriber companies (as the dashboard sign-in page lists them):');
  for (const a of seeded.roster) {
    const active = a.keys.filter((k) => k.status === 'active').length;
    const shown = `${signIn[a.subscriptionTier]}, ${a.accountId.slice(0, 8)}...`;
    console.log(`  ${shown.padEnd(30)} ${a.label.padEnd(34)} ${active} active key(s)`);
  }

  console.log('\nSample underwriting calls:');
  const runs = [
    ['Acme Lending', 'A-sandbox', 'POST', '/v1/underwrite', {
      subject_ref: 'demo-applicant-001',
      positions: [
        equity('AAPL', 50, 9_400, 7_000),
        equity('MSFT', 30, 12_600, 9_000),
        equity('JNJ', 40, 6_400, 5_500, 'XNYS'),
        equity('KO', 80, 4_800, 4_000, 'XNYS'),
      ],
      cash_value: 2_500,
    }],
    ['Acme Lending', 'A-sandbox', 'POST', '/v1/underwrite/delegated', {
      subject_ref: 'demo-applicant-002',
      accessToken: 'access-standin-covered-call',
    }],
    ['Acme Lending', 'A-sandbox', 'POST', '/v1/underwrite', {
      subject_ref: 'demo-applicant-003',
      positions: [nakedCall],
    }],
    ['Delta Capital', 'D-sandbox', 'POST', '/v1/underwrite', {
      subject_ref: 'demo-applicant-104',
      positions: [equity('NVDA', 20, 18_000, 9_000), equity('SPY', 25, 14_500, 12_000, 'ARCX')],
    }],
    ['Beacon Credit', 'B-sandbox', 'POST', '/v1/underwrite', {
      subject_ref: 'demo-applicant-207',
      positions: [equity('VTI', 60, 17_400, 15_000, 'ARCX')],
    }],
  ];
  for (const [who, label, method, path, body] of runs) {
    const report = await call(method, path, { key: key(label), body });
    console.log(`  ${who.padEnd(14)} ${path.padEnd(25)} ${body.subject_ref}: ${line(report)}`);
  }

  console.log(`
Try it:
  Dashboard        ${DASHBOARD}  (Full (23 keys) shows the most)
  API reference    ${DASHBOARD}/docs
  API console      ${DASHBOARD}/api-harness.html  (click Seed roster first)
  Guided tour      docker compose exec backend node scripts/walkthrough.mjs

Demo data ready`);
}

main().catch((e) => {
  console.error(`Seed failed: ${e.message}`);
  process.exit(1);
});
