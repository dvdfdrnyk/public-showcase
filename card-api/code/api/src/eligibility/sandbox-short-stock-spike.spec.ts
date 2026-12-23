/**
 * Phase 5.1 Q5 verification spike — short-stock signal.
 *
 * SKIPPED IN CI. Run manually in Plaid Sandbox before Plan 02 finishes the
 * short-stock detection branch in strategy-classifier.ts.
 *
 * Procedure:
 *  1. POST /sandbox/public_token/create with a custom_user JSON containing:
 *        {
 *          "override_accounts": [{
 *            "type": "investment", "subtype": "brokerage",
 *            "holdings": [{ "quantity": -100, "security": { "ticker_symbol": "AAPL", "currency": "USD" } }]
 *          }]
 *        }
 *  2. Exchange the public_token, call /investments/holdings/get.
 *  3. Assert response.data.holdings[0].quantity === -100 (literal signed value).
 *  4. If Plaid forwards a different signal (e.g. via account.subtype === 'margin'),
 *     update the short-stock detection branch in strategy-classifier.ts (Plan 02)
 *     to consult that signal instead.
 *
 * Outcome shapes Q5 default (5.1-CONTEXT.md "Claude's Discretion") and the
 * F7 fixture (short stock + short put → covered_put → soft_demote).
 */
describe.skip('Plaid Sandbox short-stock signal — manual verification', () => {
  it('forwards Holding.quantity sign verbatim when custom_user JSON specifies quantity:-100', () => {
    // Run via the existing apps/api/tools/test-engine-live.mjs harness pattern
    // OR a one-off script. Document the result in Plan 02's SUMMARY.md.
    expect(true).toBe(true);
  });
});
