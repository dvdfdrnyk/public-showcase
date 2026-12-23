/**
 * Wave 0 RED scaffold (plan 08-01, Task 1) — listener-attach-order regression.
 *
 * REGRESSION ANCHOR (ported from the v1 reference):
 *   `4. Code/risk-engine/backend/src/risk/listeners.test.js`
 *   + `4. Code/risk-engine/backend/src/routes/sim.js` lines 204-222.
 *
 * The v1 engine attaches domain listeners in a FIXED, load-bearing order at
 * session create (sim.js:220-222):
 *
 *     attachRiskListeners(store, id);       // risk      FIRST
 *     attachPortfolioListeners(store, id);  // portfolio SECOND
 *     attachAnalyticsListeners(store, id);  // analytics LAST  (D.3a reorder)
 *
 * Node EventEmitter FIFO dispatch carries the call-order into the emit-order.
 * The order is load-bearing because downstream handlers read upstream writes in
 * the SAME dispatch:
 *   - tick:          analytics reads cache.pVar99 that risk's tick handler wrote.
 *   - day_boundary:  portfolio's lockPortLogDay reads riskLog entries that risk's
 *                    day-boundary handler (checkConcVolAlerts) pushed; analytics
 *                    runs LAST so its day_boundary perfMetrics sees portfolio's
 *                    just-appended dailyRows row.
 *
 * The C.5c regression spec phrases the invariant as:
 *   "risk pushes riskLog FIRST, portfolio commits portLog SECOND".
 *
 * CARRY-TO-23-STREET: per 08-PATTERNS § "Engine lift" rule 1, this ordering
 * constraint carries verbatim into the NestJS lift. In the request-response
 * NestJS engine the registry collapses to a fixed sequential pipeline, but the
 * `risk → portfolio → analytics` ordering of the lifted attach/sequence MUST be
 * preserved and asserted. The lifted module that exposes the attach order does
 * NOT exist yet — plan 08-04/08-06 land it. Until then this spec is RED.
 *
 * RED expectation: the import below resolves nothing (the lifted attach-order
 * module is not yet created), so the suite fails at load / assertion time. This
 * is the intended Nyquist precondition — downstream plans turn it GREEN.
 */

// The not-yet-lifted attach site. When 08-04/08-06 lands the NestJS engine
// listener/sequence module, it will export `getListenerAttachOrder()` (or an
// equivalent ordered-registry accessor) returning the domain attach order as a
// string array. This import path does NOT resolve today → RED.
//
// eslint-disable-next-line @typescript-eslint/no-var-requires
let getListenerAttachOrder: (() => string[]) | undefined;
try {
  // Dynamic require so the spec file still parses/loads; the assertion below
  // fails (RED) because the module + export do not exist yet.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ({ getListenerAttachOrder } = require('../engine-listeners'));
} catch {
  getListenerAttachOrder = undefined;
}

describe('risk-engine listener attach order (Wave 0 RED — ported from v1 listeners.test.js)', () => {
  it('attaches in the order risk → portfolio → analytics (current Express order, sim.js:204-222)', () => {
    // RED: the lifted attach-order accessor does not exist yet.
    expect(typeof getListenerAttachOrder).toBe('function');

    const order = getListenerAttachOrder!();
    expect(order).toEqual(['risk', 'portfolio', 'analytics']);

    // The ordering invariant the v1 C.5c spec anchors: risk before portfolio.
    expect(order.indexOf('risk')).toBeLessThan(order.indexOf('portfolio'));
  });

  it('preserves the dispatch order: risk pushes riskLog FIRST, portfolio commits portLog SECOND', () => {
    // Ported assertion phrasing from v1 listeners.test.js regression anchor.
    // RED until the lifted engine exposes its dispatch sequence.
    expect(typeof getListenerAttachOrder).toBe('function');

    const order = getListenerAttachOrder!();
    const riskIdx = order.indexOf('risk');
    const portfolioIdx = order.indexOf('portfolio');
    expect(riskIdx).toBeGreaterThanOrEqual(0);
    expect(portfolioIdx).toBeGreaterThanOrEqual(0);
    expect(riskIdx).toBeLessThan(portfolioIdx); // risk FIRST, portfolio SECOND
  });
});
