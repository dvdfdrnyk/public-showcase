// A guided tour of the B2B underwriting API, run against the local stack:
//
//   docker compose exec backend node scripts/walkthrough.mjs
//
// It signs in as one subscriber company, makes its own API keys through the
// dashboard's API, calls the public /v1 API with them, and revokes them at the
// end. Each step prints the request and the part of the response that matters.

const API = (process.env.API_BASE ?? 'http://localhost:8090').replace(/\/$/, '');
const usd = (n) =>
  Number(n ?? 0).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, path, { key, session, body, quiet } = {}) {
  // Keyed calls are paced: each key also has a burst allowance of 3 calls per 2 seconds.
  if (key) await sleep(700);
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
      ...(session ? { 'X-Subscriber-Session': session } : {}),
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
  if (!quiet) console.log(`  ${method} ${path} -> ${res.status}`);
  return { status: res.status, json };
}

const equity = (ticker, quantity, value, mic = 'XNAS') => ({
  ticker,
  quantity,
  value,
  cost_basis: null,
  type: 'equity',
  subtype: 'common stock',
  market_identifier_code: mic,
  is_cash_equivalent: false,
});

const portfolio = [
  equity('AAPL', 50, 9_400),
  equity('MSFT', 30, 12_600),
  equity('JNJ', 40, 6_400, 'XNYS'),
  equity('KO', 80, 4_800, 'XNYS'),
];

function verdict(r) {
  if (!r) return 'no report';
  if (r.decision_status === 'denied') return `denied, reason codes: ${(r.reason_codes ?? []).join(', ')}`;
  const apr = r.apr_tier === 'connected_12pct' ? '12% APR (Plaid-verified)' : '30% APR (self-reported)';
  return `approved, credit line ${usd(r.credit_limit)}, ${apr}`;
}

// Each step checks its result, so the tour doubles as an end-to-end check
// (the repo's CI runs it). Any surprise is listed at the end, with exit code 1.
const problems = [];
const check = (ok, what) => {
  if (!ok) problems.push(what);
};

async function main() {
  console.log('\n1. Sign in to the dashboard API as a subscriber company');
  const roster = await call('GET', '/dev/roster');
  const acme = roster.json.find((r) => r.subscriptionTier === 'full');
  const session = acme.sessionToken;
  console.log(`     signed in as the full-tier company (${acme.keyCount} active keys)`);

  console.log('\n2. Make two API keys: a full-tier key and a base-tier key');
  const full = (await call('POST', '/subscriber/keys', {
    session,
    body: { env: 'sandbox', outputTier: 'full', rateTier: 'full' },
  })).json;
  const base = (await call('POST', '/subscriber/keys', {
    session,
    body: { env: 'sandbox', outputTier: 'base', rateTier: 'base' },
  })).json;
  console.log(`     ${full.displayPrefix}... (full) and ${base.displayPrefix}... (base)`);
  console.log('     The whole key is shown once; only a hash is stored.');

  console.log('\n3. Underwrite a self-reported portfolio (Mode A)');
  const a = await call('POST', '/v1/underwrite', {
    key: full.full,
    body: { subject_ref: 'tour-applicant-1', positions: portfolio, cash_value: 2_500 },
  });
  const r = a.json;
  console.log(`     ${verdict(r)}`);
  check(a.status === 201 && r?.decision_status === 'approved', 'Mode A should be approved');
  if (r?.var?.parametric) {
    console.log(`     1-day 99% VaR ${usd(r.var.parametric.v99)}, LTV ${(r.ltv * 100).toFixed(0)}%`);
  }
  if (r?.concentration) {
    const n = Number(r.concentration.effective_n).toFixed(1);
    console.log(`     largest position ${r.concentration.max_ticker}, effective number of positions ${n}`);
  }

  console.log('\n4. The same call on the base-tier key returns fewer fields');
  const b = await call('POST', '/v1/underwrite', {
    key: base.full,
    body: { subject_ref: 'tour-applicant-1', positions: portfolio, cash_value: 2_500 },
  });
  console.log(`     full tier: ${Object.keys(r ?? {}).length} fields; base tier: ${Object.keys(b.json ?? {}).length} fields`);
  console.log(`     base tier gets: ${Object.keys(b.json ?? {}).join(', ')}`);
  check(b.status === 201 && !('var' in (b.json ?? {})) && 'var' in (r ?? {}), 'the base tier should omit VaR');

  console.log('\n5. A short call with no shares behind it is denied by the eligibility gate');
  const d = await call('POST', '/v1/underwrite', {
    key: full.full,
    body: {
      subject_ref: 'tour-applicant-2',
      positions: [{
        ticker: null, quantity: -100, value: -250, cost_basis: null, type: 'derivative', subtype: 'option',
        option_contract: { contract_type: 'call', expiration_date: '2027-06-18', strike_price: 200, underlying_security_ticker: 'AAPL' },
        market_identifier_code: 'XNAS', is_cash_equivalent: false,
      }],
    },
  });
  console.log(`     ${verdict(d.json)}`);
  check(d.json?.decision_status === 'denied', 'the naked short call should be denied');

  console.log('\n6. Underwrite from a delegated Plaid access token (Mode C, local Plaid stand-in)');
  const c = await call('POST', '/v1/underwrite/delegated', {
    key: full.full,
    body: { subject_ref: 'tour-applicant-3', accessToken: 'access-standin-covered-call' },
  });
  console.log(`     ${verdict(c.json)}`);
  check(c.json?.apr_tier === 'connected_12pct', 'Mode C should get the 12% tier');
  console.log('     The covered call is recognized; its option leg is left out of the collateral.');

  console.log('\n7. Plaid Hosted Link (Mode B): mint a link, then finish the session');
  const link = await call('POST', '/v1/underwrite/plaid-link', {
    key: full.full,
    body: { subject_ref: 'tour-applicant-4' },
  });
  console.log(`     link token ${String(link.json?.linkToken).slice(0, 22)}...`);
  const done = await call('POST', '/dev/standin/hosted-link/complete', {
    body: { link_token: link.json?.linkToken, sample: 'diversified' },
  });
  console.log(`     signed SESSION_FINISHED webhook -> ${done.json?.webhookStatus}, reports computed: ${done.json?.webhookResponse?.computed ?? 0}`);
  const forged = await call('POST', '/v1/plaid/webhook', {
    body: { webhook_type: 'LINK', webhook_code: 'SESSION_FINISHED', status: 'SUCCESS', public_tokens: ['public-standin-diversified'] },
    quiet: true,
  });
  console.log(`     the same webhook without Plaid's signature -> ${forged.status}`);
  check(done.json?.webhookResponse?.computed === 1, 'the signed webhook should compute one report');
  check(forged.status === 401, 'an unsigned webhook should get 401');

  console.log("\n8. Tenant isolation: another company's key can't read this report");
  const delta = (await call('GET', '/dev/roster', { quiet: true })).json.find((x) => x.subscriptionTier === 'standard' && x.keyCount > 0);
  const other = (await call('POST', '/subscriber/keys', {
    session: delta.sessionToken,
    body: { env: 'sandbox', outputTier: 'standard', rateTier: 'standard' },
    quiet: true,
  })).json;
  const own = await call('GET', `/v1/reports/${r.report_id}`, { key: full.full });
  const cross = await call('GET', `/v1/reports/${r.report_id}`, { key: other.full });
  console.log(`     owner -> ${own.status}; other company -> ${cross.status} (no hint the report exists)`);
  const bad = await call('GET', `/v1/reports/${r.report_id}`, { key: 'sk_sandbox_not-a-real-key-0000000000', quiet: true });
  console.log(`     unknown key -> ${bad.status}`);
  check(own.status === 200 && cross.status === 403 && bad.status === 401, 'isolation: expected 200, 403, 401');

  console.log('\n9. Rate limits per key: the base tier allows 6 calls a minute');
  const codes = [];
  for (let i = 0; i < 6; i += 1) {
    const res = await call('GET', `/v1/reports/${r.report_id}`, { key: base.full, quiet: true });
    codes.push(res.status);
  }
  console.log(`     six more calls on the base key -> ${codes.join(' ')}`);
  check(codes.includes(429), 'the base key should hit its limit');

  console.log('\n10. A large portfolio goes to the async bulk lane (over 20 positions)');
  const big = Array.from({ length: 25 }, (_, i) => equity(`T${String(i).padStart(2, '0')}`, 10, 1_000 + i * 10));
  const q = await call('POST', '/v1/underwrite', {
    key: full.full,
    body: { subject_ref: 'tour-applicant-5', positions: big },
  });
  console.log(`     ${q.json?.mode} ${q.json?.status}, poll ${q.json?.poll?.url}`);
  let job = null;
  for (let i = 0; i < 20 && q.json?.jobId; i += 1) {
    await sleep(500);
    job = (await call('GET', `/v1/jobs/${q.json.jobId}`, { key: full.full, quiet: true })).json;
    if (job?.status === 'done' || job?.status === 'failed') break;
  }
  console.log(`     job ${job?.status ?? 'still queued'}: ${verdict(job?.report)}`);
  check(q.status === 202 && job?.status === 'done', 'the bulk job should finish');

  console.log('\n11. Usage and simulated cost, as the dashboard shows them');
  const usage = await call('GET', '/subscriber/usage', { session });
  const u = usage.json ?? {};
  const cost = Number(u.simulatedCostUsd ?? 0).toFixed(3);
  console.log(`     ${u.counts ?? '-'} metered calls, simulated cost $${cost} (no real billing)`);

  console.log('\n12. Revoke the keys this tour made');
  for (const k of [full, base]) await call('DELETE', `/subscriber/keys/${k.apiKeyId}`, { session });
  await call('DELETE', `/subscriber/keys/${other.apiKeyId}`, { session: delta.sessionToken, quiet: true });
  const after = await call('GET', `/v1/reports/${r.report_id}`, { key: full.full, quiet: true });
  console.log(`     the revoked key now gets ${after.status}`);
  check(after.status === 401, 'a revoked key should get 401');

  if (problems.length > 0) {
    console.error(`\nWalkthrough found unexpected results:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log('\nDone. The reports from this tour are in the dashboard under the full-tier company.\n');
}

main().catch((e) => {
  console.error(`Walkthrough failed: ${e.message}`);
  process.exit(1);
});
