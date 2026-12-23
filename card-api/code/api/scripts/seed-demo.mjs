// Seeds the local demo stack (the `seed` service in docker-compose.yml).
//
//   1. Waits for the API's /health.
//   2. POST /dev/seed-roster: creates the nine demo cardholders, their sample
//      brokerage accounts and holdings (src/dev/seed-roster.ts).
//   3. GET /portfolio/summary as each cardholder, which runs the eligibility
//      gate and the risk engine and stores each starting verdict.
//
// Every run starts the demo from the same state.

const API = (process.env.API_BASE ?? 'http://api:8080').replace(/\/$/, '');

const USERS = [
  'eligible-low',
  'eligible-med',
  'eligible-high',
  'eligible-critical',
  'unconnected',
  'unconnected-eligible-1',
  'unconnected-eligible-2',
  'ineligible',
  'multi-account',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHealth() {
  for (let i = 0; i < 90; i++) {
    try {
      const res = await fetch(`${API}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await sleep(2000);
  }
  throw new Error(`API did not answer at ${API}/health`);
}

async function main() {
  await waitForHealth();

  const seeded = await fetch(`${API}/dev/seed-roster`, { method: 'POST' });
  if (!seeded.ok) throw new Error(`seed-roster failed: ${seeded.status} ${await seeded.text()}`);
  const { seeded: count } = await seeded.json();
  console.log(`Seeded ${count} demo cardholders.`);

  const rows = [];
  for (const u of USERS) {
    const res = await fetch(`${API}/portfolio/summary`, {
      headers: { Authorization: `Bearer demo-token-${u}` },
    });
    if (!res.ok) throw new Error(`summary for demo-${u} failed: ${res.status} ${await res.text()}`);
    const { summary, assessment } = await res.json();
    rows.push({
      cardholder: `demo-${u}`,
      portfolio: Math.round(summary?.totalValue ?? 0),
      aprTier: assessment?.aprTier ?? '-',
      creditLimit: Math.round(Number(assessment?.creditLimitRecommendation ?? 0)),
    });
  }
  console.table(rows);
  console.log('Demo data ready. Card app: http://localhost:5173  API: http://localhost:8080');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
