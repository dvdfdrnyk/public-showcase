// risk-core on sample portfolios: `npm run demo` (the start scripts run it).
//
// 1. Eligibility: three Plaid-shaped portfolios from the test fixtures go
//    through the strategy classifier and the eligibility gate.
// 2. Risk and credit: a five-stock sample portfolio, with seeded synthetic
//    daily returns, goes through the full compute (VaR three ways,
//    concentration, the blended-LTV credit limit).
//
// Everything here is sample data. Nothing touches the network.

import { classifyHoldings, evaluateEligibility, runRiskCompute } from '../src';
import { makeMulberry32, setRng } from '../src/math/prng';
import {
  makeF1Clean,
  makeF3CoveredCall,
  makeF4NakedShortCall,
} from '../src/eligibility/test-fixtures';

const usd = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

console.log('\n1. Eligibility gate\n');
const cases = [
  ['Clean equities (AAPL shares)', makeF1Clean()],
  ['Covered call (100 AAPL + 1 short call)', makeF3CoveredCall()],
  ['Naked short call (1 short AAPL call)', makeF4NakedShortCall()],
] as const;
for (const [label, f] of cases) {
  const classification = classifyHoldings(f.holdings, f.securities, f.accounts);
  const outcome = evaluateEligibility(classification, 'on_demand');
  const codes = outcome.reasonCodes.map((r) => `${r.code} (${r.severity})`).join(', ') || 'none';
  console.log(`  ${label}`);
  console.log(`    outcome: ${outcome.outcome}   reasons: ${codes}\n`);
}

console.log('2. Risk compute and credit limit\n');
// Seed every random draw (synthetic returns and the Monte Carlo VaR), so the
// output is the same on every run.
const rand = makeMulberry32(23);
setRng(rand);
const normal = () => Math.sqrt(-2 * Math.log(Math.max(rand(), 1e-12))) * Math.cos(2 * Math.PI * rand());
const portfolio = [
  { symbol: 'AAPL', quantity: 300, price: 200, vol: 0.24 },
  { symbol: 'MSFT', quantity: 120, price: 400, vol: 0.22 },
  { symbol: 'GOOGL', quantity: 200, price: 150, vol: 0.28 },
  { symbol: 'AMZN', quantity: 150, price: 180, vol: 0.31 },
  { symbol: 'NVDA', quantity: 100, price: 120, vol: 0.48 },
];
const market = Array.from({ length: 504 }, () => normal());
const holdings = portfolio.map((p, i) => ({
  id: `h${i + 1}`,
  symbol: p.symbol,
  quantity: p.quantity,
  marketValue: p.quantity * p.price,
  vol: p.vol,
  // Daily log returns: a shared market factor plus noise, about 0.5 correlated.
  logReturns: market.map(
    (m) => (p.vol / Math.sqrt(252)) * (0.7 * m + 0.71 * normal()),
  ),
}));

const result = runRiskCompute({ holdings, cashValue: 5_000 });
for (const h of holdings) {
  console.log(`  ${h.symbol.padEnd(6)} ${String(h.quantity).padStart(4)} shares  ${usd(h.marketValue).padStart(9)}  vol ${pct(h.vol)}`);
}
console.log('');
console.log(`  Equity value            ${usd(result.meta.equityMV)}  (+ ${usd(5_000)} cash)`);
console.log(`  Portfolio vol (annual)  ${pct(result.parametric.portVolAnn)}`);
console.log(`  1-day 99% VaR           parametric ${usd(result.parametric.v99)}, Monte Carlo ${usd(result.mc.v99)}${result.hist ? `, historical ${usd(result.hist.v99)}` : ''}`);
console.log(`  10-day haircut          ${pct(result.haircut10d)}`);
console.log(`  Blended LTV             ${pct(result.credit.blendedLTV)} (effective ${pct(result.credit.effectiveLTV)})`);
console.log(`  Credit limit            ${usd(result.credit.creditLim)}\n`);
