import { describe, it, expect } from 'vitest';
import {
  MACHINE_ALLOWLIST,
  HOST_ADMIN_ROUTES,
  INSTALLATION_TOKEN_ROUTES,
  isAllowlisted,
  isHostAdminRoute,
  isInstallationTokenRoute,
  isWriteMethod,
} from '@/lib/machine-allowlist';

// Pure-function unit tests — no DB, no MongoMemoryServer (mirrors the style of
// route-level tests like accounts/route.test.ts but with zero I/O needed).

describe('machine-allowlist', () => {
  // #7 DENY-BY-DEFAULT (SR-05) ------------------------------------------------
  describe('deny-by-default', () => {
    it('rejects a fabricated route that is not in the allowlist', () => {
      expect(isAllowlisted('GET', '/api/machine/__nope__')).toBe(false);
    });

    it('rejects a fabricated route nested under an otherwise-allowlisted prefix', () => {
      expect(isAllowlisted('GET', '/api/machine/projects/507f1f77bcf86cd799439011/__nope__')).toBe(
        false,
      );
    });

    it('accepts a dynamic :id segment against an allowlisted GET route', () => {
      expect(isAllowlisted('GET', '/api/machine/projects/507f1f77bcf86cd799439011')).toBe(true);
    });

    it('accepts every intended v1 route for GET (positive coverage — catches an accidental future removal)', () => {
      const sampleRequests: Array<[string, string]> = [
        ['GET', '/api/machine/accounts'],
        ['GET', '/api/machine/projects'],
        ['GET', '/api/machine/projects/507f1f77bcf86cd799439011'],
        ['GET', '/api/machine/projects/507f1f77bcf86cd799439011/inbox'],
        ['GET', '/api/machine/projects/507f1f77bcf86cd799439011/inbox/42'],
        ['GET', '/api/machine/inbox/search'],
        ['GET', '/api/machine/tags'],
        // repo/file + repo/structure DEFERRED out of the v1 allowlist
        // (operator confirm, David, 2026-07-24) — see machine-allowlist.ts.
      ];
      for (const [method, path] of sampleRequests) {
        expect(isAllowlisted(method, path)).toBe(true);
      }
      // Sanity: the positive-coverage list above must actually exercise every
      // entry declared in MACHINE_ALLOWLIST, not just a subset of it.
      expect(sampleRequests).toHaveLength(MACHINE_ALLOWLIST.length);
    });
  });

  // #3 HOST ESCALATION (T-03 / G-07 — unconditional) --------------------------
  describe('unconditional host-admin exclusion', () => {
    it('flags every HOST_ADMIN_ROUTES entry as a host-admin route', () => {
      for (const route of HOST_ADMIN_ROUTES) {
        const concretePath = route.replace(/:[a-zA-Z]+/g, '507f1f77bcf86cd799439011');
        expect(isHostAdminRoute(concretePath)).toBe(true);
      }
    });

    it('denies every HOST_ADMIN_ROUTES entry via isAllowlisted even for GET (no role gate)', () => {
      for (const route of HOST_ADMIN_ROUTES) {
        const concretePath = route.replace(/:[a-zA-Z]+/g, '507f1f77bcf86cd799439011');
        expect(isAllowlisted('GET', concretePath)).toBe(false);
      }
    });

    it('isHostAdminRoute takes no role/user argument — a host-owned credential gets no exception', () => {
      // isHostAdminRoute.length is the function's declared parameter count.
      expect(isHostAdminRoute.length).toBe(1);
    });
  });

  // #12 WRITE DENIAL (GATE-4) --------------------------------------------------
  describe('write denial', () => {
    it('flags every non-GET/HEAD method as a write method', () => {
      for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
        expect(isWriteMethod(method)).toBe(true);
      }
    });

    it('does not flag GET/HEAD as write methods', () => {
      expect(isWriteMethod('GET')).toBe(false);
      expect(isWriteMethod('HEAD')).toBe(false);
    });

    it('denies a mutating method against every allowlisted GET route', () => {
      for (const entry of MACHINE_ALLOWLIST) {
        for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
          const concretePath = entry.pattern.replace(/:[a-zA-Z]+/g, '507f1f77bcf86cd799439011');
          expect(isAllowlisted(method, concretePath)).toBe(false);
        }
      }
    });
  });

  // SR-14 boundary — installation-token routes never appear in the allowlist
  describe('installation-token boundary (SR-14)', () => {
    it('MACHINE_ALLOWLIST patterns never intersect INSTALLATION_TOKEN_ROUTES', () => {
      const allowlistPatterns = new Set<string>(MACHINE_ALLOWLIST.map((e) => e.pattern));
      const intersection = INSTALLATION_TOKEN_ROUTES.filter((route: string) =>
        allowlistPatterns.has(route),
      );
      expect(intersection).toEqual([]);
    });

    it('flags every INSTALLATION_TOKEN_ROUTES entry as an installation-token route', () => {
      for (const route of INSTALLATION_TOKEN_ROUTES) {
        const concretePath = route.replace(/:[a-zA-Z]+/g, '507f1f77bcf86cd799439011');
        expect(isInstallationTokenRoute(concretePath)).toBe(true);
      }
    });

    it('denies every INSTALLATION_TOKEN_ROUTES entry via isAllowlisted even for GET', () => {
      for (const route of INSTALLATION_TOKEN_ROUTES) {
        const concretePath = route.replace(/:[a-zA-Z]+/g, '507f1f77bcf86cd799439011');
        expect(isAllowlisted('GET', concretePath)).toBe(false);
      }
    });
  });
});
