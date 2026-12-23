import { freshnessCheck } from '../src/profile/cross-reference.service';

/**
 * The §9 application-freshness check (cross-reference.service, check f). Pure date arithmetic
 * against a supplied as-of date (no wall clock), so it runs here without a database.
 *
 * The fault pinned here: with no application date the check read "The application is 0 days old,
 * outside the 90-day freshness window", which contradicts itself. A missing date now says so.
 */
describe('application freshness check', () => {
  const asOf = new Date('2026-05-01T00:00:00Z');

  it.each([
    ['no application date', null],
    ['an application date that is not a date', new Date('not a date')],
  ])('with %s, says the date is missing instead of reporting an age', (_label, applicationDate) => {
    const r = freshnessCheck(applicationDate, asOf, 90);

    expect(r.check).toBe('application_freshness');
    // Still a finding for the broker to resolve: the window could not be checked.
    expect(r.bucket).toBe('mismatch');
    expect(r.similarity).toBe(0);
    expect(r.compared).toEqual({ statement: null, application: '90-day window' });
    expect(r.detail).toBe('The application date is missing, so the 90-day freshness window cannot be checked.');
    expect(r.detail).not.toMatch(/days old/);
  });

  it('an application inside the window matches, with its age', () => {
    const r = freshnessCheck(new Date('2026-03-02T00:00:00Z'), asOf, 90);

    expect(r.bucket).toBe('match');
    expect(r.similarity).toBe(100);
    expect(r.compared).toEqual({ statement: '60 days old', application: '90-day window' });
    expect(r.detail).toBe('The application is 60 days old, within the 90-day freshness window.');
  });

  it('an application older than the window is a mismatch, with its age', () => {
    const r = freshnessCheck(new Date('2025-01-15T00:00:00Z'), asOf, 90);

    expect(r.bucket).toBe('mismatch');
    expect(r.compared.statement).toBe('471 days old');
    expect(r.detail).toBe('The application is 471 days old, outside the 90-day freshness window.');
  });
});
