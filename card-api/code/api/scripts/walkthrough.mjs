// A guided tour of the card API, run against the local stack:
//
//   docker compose exec api node scripts/walkthrough.mjs
//
// Each step prints the request and the part of the response that matters.

const API = (process.env.API_BASE ?? 'http://localhost:8080').replace(/\/$/, '');
const usd = (n) =>
  Number(n ?? 0).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, path, token, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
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
  console.log(`  ${method} ${path}${token ? `  (as ${token.replace('demo-token-', '')})` : ''} -> ${res.status}`);
  return { status: res.status, json };
}

function verdictLine(v) {
  if (!v) return 'no verdict';
  if (v.denied) return 'denied (the cardholder sees one generic message)';
  const apr = v.aprTier === 'connected_12pct' ? '12% APR' : '30% APR';
  const ltv = v.ltv == null ? '' : `, LTV ${(v.ltv * 100).toFixed(0)}%`;
  return `${apr}, credit line ${usd(v.creditLimitRecommendation)}${ltv}`;
}

async function main() {
  console.log('\n1. Health');
  const health = await call('GET', '/health');
  console.log(`     status: ${health.json?.status}, database: ${health.json?.database ?? health.json?.db ?? '-'}`);

  console.log('\n2. A connected cardholder reads their own verdict and holdings');
  const med = await call('GET', '/risk/demo-eligible-med', 'demo-token-eligible-med');
  console.log(`     ${verdictLine(med.json)}`);
  const holdings = await call('GET', '/portfolio/holdings', 'demo-token-eligible-med');
  const rows = Array.isArray(holdings.json) ? holdings.json : holdings.json?.holdings ?? [];
  console.log(`     ${rows.length} holdings`);

  console.log("\n3. Access scope: a cardholder can't read another cardholder; dev/ops can");
  const other = await call('GET', '/risk/demo-eligible-low', 'demo-token-eligible-med');
  console.log(`     cardholder -> ${other.status === 403 ? '403 forbidden, as intended' : other.status}`);
  const ops = await call('GET', '/risk/demo-eligible-low', 'demo-token-devops');
  console.log(`     dev/ops -> ${verdictLine(ops.json)}`);

  console.log('\n4. Connecting a brokerage moves an unconnected cardholder from 30% to 12% APR');
  const who = 'demo-token-unconnected-eligible-2';
  const accounts = await call('GET', '/portfolio/accounts', who);
  if (Array.isArray(accounts.json) && accounts.json.length > 0) {
    console.log('     already connected in this run: restart the stack to see the change again');
  } else {
    const before = await call('GET', '/risk/demo-unconnected-eligible-2', who);
    console.log(`     before: ${verdictLine(before.json)}`);
    await call('POST', '/portfolio/link-token', who);
    const ex = await call('POST', '/portfolio/exchange-token', who, { publicToken: 'public-standin-3' });
    console.log(`     linked ${ex.json?.institutionName} through the local Plaid stand-in`);
    await sleep(500);
    const after = await call('GET', '/risk/demo-unconnected-eligible-2', who);
    console.log(`     after:  ${verdictLine(after.json)}`);
  }

  console.log('\n5. Holdings the eligibility gate rejects (a naked short call)');
  const denied = await call('GET', '/risk/demo-ineligible', 'demo-token-ineligible');
  console.log(`     cardholder sees: ${verdictLine(denied.json)}`);
  const deniedOps = await call('GET', '/risk/demo-ineligible', 'demo-token-devops');
  const codes = deniedOps.json?.reasonCodes?.join(', ');
  console.log(`     dev/ops sees the reason codes: ${codes || '-'}`);

  console.log('\n6. Live market simulation: the credit line moves with simulated prices');
  await call('POST', '/dev/sim-live/start', null, { userId: 'demo-eligible-high', speed: 10 });
  await sleep(4000);
  const sim = await call('GET', '/portfolio/sim-state', 'demo-token-eligible-high');
  const last = sim.json?.intraday?.[sim.json.intraday.length - 1];
  if (last) {
    console.log(`     simulated portfolio ${usd(last.equityMV)}, credit line ${usd(last.creditLimit)}, LTV ${(last.ltv * 100).toFixed(1)}%`);
  }
  await call('POST', '/dev/sim-live/stop', null, { userId: 'demo-eligible-high' });
  console.log('\nDone.\n');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
