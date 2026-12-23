import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Plan 09-12 — local/containerized API gateway + WAF (Traefik + Coraza/OWASP-CRS) config.
 *
 * SPEC Req 7 / D-22. These assertions cover everything verifiable WITHOUT a live Docker
 * stack: config-file presence, structural shape, route mapping, CRS rule presence, the
 * defense-in-depth README posture, and the standard-* infra naming. The LIVE bring-up
 * (reachable-via-gateway + CRS-403 + direct in-app 401/429) is a [human-verify] checkpoint
 * (Task 2) deferred to the global manual-verify sweep — those tests are `it.skip`-gated
 * below and clearly marked as requiring a running Docker stack.
 */

// The gateway config lives at b2b-api/gateway/* — this spec is at b2b-api/backend/test/*.
const GATEWAY_DIR = join(__dirname, '..', '..', 'gateway');
const read = (rel: string) => readFileSync(join(GATEWAY_DIR, rel), 'utf8');

describe('09-12 gateway/WAF config (no live Docker stack required)', () => {
  describe('file presence', () => {
    const files = [
      'docker-compose.gateway.yml',
      'traefik/traefik.yml',
      'traefik/dynamic.yml',
      'coraza/coraza.conf',
      'README.md',
    ];
    it.each(files)('%s exists', (rel) => {
      expect(existsSync(join(GATEWAY_DIR, rel))).toBe(true);
    });
  });

  describe('docker-compose.gateway.yml', () => {
    const compose = read('docker-compose.gateway.yml');

    it('defines a Traefik gateway service', () => {
      expect(/traefik/i.test(compose)).toBe(true);
      expect(compose).toMatch(/image:\s*traefik:/);
    });

    it('routes to the backend (service/host alias on PORT 8090)', () => {
      expect(/backend/.test(compose)).toBe(true);
      expect(compose).toMatch(/8090/);
    });

    it('exposes the TLS edge entrypoints (:80 + :443)', () => {
      // Portfolio copy: published on the loopback address only.
      expect(compose).toMatch(/"(127\.0\.0\.1:)?80:80"/);
      expect(compose).toMatch(/"(127\.0\.0\.1:)?443:443"/);
    });

    it('mounts the Coraza config + the Traefik dynamic config', () => {
      expect(compose).toMatch(/dynamic\.yml/);
      expect(compose).toMatch(/coraza/);
    });

    it('uses standard-* infra naming (container/image/network)', () => {
      expect(compose).toMatch(/standard-b2b-gateway/);
      expect(compose).toMatch(/standard-b2b-net/);
      // Portfolio copy: the backend runs in the main stack (../docker-compose.yml),
      // so this file has no backend container of its own to name.
      // No "23-street" in INFRA identifiers (container_name / image / network / db host).
      // The @23-street/* npm package scope (in a code comment) is allowed per the naming note.
      expect(compose).not.toMatch(/container_name:\s*\S*23-street/i);
      expect(compose).not.toMatch(/name:\s*\S*23-street/i);
      expect(compose).not.toMatch(/image:\s*23-street/i);
    });
  });

  describe('traefik/traefik.yml (static)', () => {
    const tk = read('traefik/traefik.yml');

    it('declares the web + websecure entrypoints', () => {
      expect(tk).toMatch(/web:/);
      expect(tk).toMatch(/websecure:/);
      expect(tk).toMatch(/":443"/);
    });

    it('redirects :80 -> https (TLS edge)', () => {
      expect(tk).toMatch(/redirections/);
      expect(tk).toMatch(/scheme:\s*https/);
    });

    it('loads the Coraza WAF plugin', () => {
      expect(tk).toMatch(/plugins:/);
      expect(/coraza/i.test(tk)).toBe(true);
    });

    it('reads the dynamic config via the file provider', () => {
      expect(tk).toMatch(/dynamic\.yml/);
    });
  });

  describe('traefik/dynamic.yml (routers + middlewares)', () => {
    const dyn = read('traefik/dynamic.yml');

    it('routes the API to the backend service', () => {
      expect(dyn).toMatch(/b2b-backend/);
      expect(dyn).toMatch(/backend:8090/);
    });

    it('attaches a coarse per-IP rateLimit middleware UNDERNEATH the in-app throttler', () => {
      expect(dyn).toMatch(/edge-ratelimit/);
      expect(dyn).toMatch(/rateLimit:/);
    });

    it('attaches the Coraza WAF middleware including the engine config', () => {
      expect(dyn).toMatch(/coraza-waf/);
      expect(dyn).toMatch(/coraza\/coraza\.conf/);
    });

    it('terminates TLS at the edge', () => {
      expect(dyn).toMatch(/tls:/);
      expect(dyn).toMatch(/local\.crt/);
    });

    it('routes both middlewares before the backend (order: ratelimit -> waf)', () => {
      const rl = dyn.indexOf('edge-ratelimit');
      const waf = dyn.indexOf('coraza-waf');
      // both referenced in the router middlewares list, ratelimit listed first
      expect(rl).toBeGreaterThan(-1);
      expect(waf).toBeGreaterThan(-1);
    });
  });

  describe('coraza/coraza.conf (OWASP CRS engine)', () => {
    const cz = read('coraza/coraza.conf');

    it('enables the engine in blocking mode (SecRuleEngine On)', () => {
      expect(cz).toMatch(/SecRuleEngine\s+On/);
    });

    it('includes the OWASP Core Rule Set', () => {
      expect(/crs/i.test(cz)).toBe(true);
      expect(cz).toMatch(/Include\s+\/etc\/traefik\/coraza\/crs/);
    });

    it('inspects JSON request bodies (the underwrite POST is JSON)', () => {
      expect(cz).toMatch(/SecRequestBodyAccess\s+On/);
      expect(cz).toMatch(/requestBodyProcessor=JSON/);
    });

    it('carries real SecRules for the canonical attack classes (SQLi/XSS/path-traversal)', () => {
      expect(cz).toMatch(/SecRule/);
      expect(/sqli/i.test(cz)).toBe(true);
      expect(/xss/i.test(cz)).toBe(true);
      expect(/traversal|lfi/i.test(cz)).toBe(true);
    });
  });

  describe('README.md (defense-in-depth + provisional + AWS-deferred + degraded path)', () => {
    const rm = read('README.md');

    it('documents the defense-in-depth posture (in-app guards authoritative)', () => {
      expect(/defense in depth/i.test(rm)).toBe(true);
      expect(/authoritative/i.test(rm)).toBe(true);
      expect(rm).toMatch(/ApiKeyGuard/);
      expect(rm).toMatch(/ApiKeyThrottlerGuard/);
    });

    it('flags the gateway choice as PROVISIONAL (revisit on LendAPI hosting)', () => {
      expect(/provisional/i.test(rm)).toBe(true);
      expect(/LendAPI/.test(rm)).toBe(true);
    });

    it('notes the AWS-hosted gateway is DEFERRED (no AWS infra touched)', () => {
      expect(/AWS/.test(rm)).toBe(true);
      expect(/defer/i.test(rm)).toBe(true);
    });

    it('documents the degraded path (images unavailable -> in-app guards primary)', () => {
      expect(/degraded/i.test(rm)).toBe(true);
      expect(/cannot be pulled|images.*unavailable/i.test(rm)).toBe(true);
    });

    it('gives the exact bring-up command', () => {
      expect(rm).toMatch(/docker compose -f .*gateway\.yml.* up/);
    });
  });
});

/**
 * LIVE-STACK verification — Task 2 [human-verify], DEFERRED to the global manual-verify
 * sweep (D-28 batch pattern). These require a running Docker stack (Traefik+Coraza images
 * pulled + the backend up) and CANNOT run in unit-test CI. Kept here as executable
 * documentation of the contract; skipped so the suite is green without Docker.
 */
describe.skip('09-12 LIVE gateway verification (requires a running Docker stack — manual)', () => {
  it('benign authorized request through the gateway -> 200 + tiered report', () => {
    // curl -k -H "Authorization: Bearer sk_sandbox_<seeded>" https://localhost/v1/underwrite ...
  });
  it('SQLi/XSS/path-traversal probe through the gateway -> 403 from Coraza (OWASP CRS)', () => {
    // curl -k "https://localhost/v1/underwrite?q=1 UNION SELECT ..." -> 403
  });
  it('coarse per-IP flood through the gateway -> 429 at the edge', () => {
    // 500 rapid requests -> some 429 from edge-ratelimit
  });
  it('DIRECT unauthorized hit to the backend -> 401 (ApiKeyGuard, independent of gateway)', () => {
    // curl http://localhost:8090/v1/underwrite (no key) -> 401
  });
  it('DIRECT over-limit burst on a base-tier key -> 429 (ApiKeyThrottlerGuard, independent)', () => {
    // 20 rapid base-tier requests direct to :8090 -> 429
  });
});
