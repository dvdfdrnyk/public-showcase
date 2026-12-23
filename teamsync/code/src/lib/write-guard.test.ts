import { describe, it, expect } from 'vitest';
import { checkWrite, allowedOrigins, WRITE_REFUSED_TEXT, type WriteRequest } from './write-guard';

/** What the client receives for every refusal: one status, one sentence, nothing else. */
const BLANKET = { status: 403, body: { error: WRITE_REFUSED_TEXT } };

const SITE = 'https://teamsync.example';
const ENV = { APP_URL: `${SITE}/`, NEXT_PUBLIC_APP_URL: SITE } as unknown as NodeJS.ProcessEnv;

type Over = Omit<Partial<WriteRequest>, 'headers'> & { headers?: Record<string, string> };

function write(over: Over = {}): WriteRequest {
  const { headers, ...rest } = over;
  return {
    method: 'POST',
    pathname: '/api/projects',
    requestOrigin: SITE,
    carriesSessionCookie: true,
    demo: false,
    env: ENV,
    ...rest,
    headers: new Headers({ origin: SITE, 'content-type': 'application/json', 'content-length': '2', ...headers }),
  };
}

describe('checkWrite', () => {
  it('lets a same-origin JSON write through', () => {
    expect(checkWrite(write())).toBeNull();
    expect(checkWrite(write({ headers: { 'content-type': 'application/json; charset=utf-8' } }))).toBeNull();
    for (const method of ['PUT', 'PATCH', 'DELETE']) expect(checkWrite(write({ method }))).toBeNull();
  });

  it('refuses a cookie-carrying write from another origin, a missing origin, or a null one', () => {
    for (const origin of ['https://evil.example', 'https://teamsync.example.evil.example', 'http://teamsync.example', 'https://sub.teamsync.example', 'https://teamsync.example:8443', 'null']) {
      const refused = checkWrite(write({ headers: { origin } }));
      expect({ status: refused?.status, body: refused?.body }, origin).toEqual(BLANKET);
      expect(refused?.reason).toBe('cross_origin_request');
    }
    const noOrigin = new Headers({ 'content-type': 'application/json', 'content-length': '2' });
    expect(checkWrite({ ...write(), headers: noOrigin })?.status).toBe(403);
  });

  it('reads the Referer only when there is no Origin', () => {
    const viaReferer = new Headers({ referer: `${SITE}/projects/abc`, 'content-type': 'application/json', 'content-length': '2' });
    expect(checkWrite({ ...write(), headers: viaReferer })).toBeNull();
    const foreignReferer = new Headers({ referer: 'https://evil.example/x', 'content-type': 'application/json', 'content-length': '2' });
    expect(checkWrite({ ...write(), headers: foreignReferer })?.status).toBe(403);
    // A matching Referer does not rescue a foreign Origin.
    expect(checkWrite(write({ headers: { origin: 'https://evil.example', referer: `${SITE}/` } }))?.status).toBe(403);
  });

  it('refuses a write with a body that is not JSON, except the multipart upload', () => {
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'application/jsonx', 'text/json']) {
      const refused = checkWrite(write({ headers: { 'content-type': type } }));
      expect({ status: refused?.status, body: refused?.body }, type).toEqual(BLANKET);
      expect(refused?.reason).toBe('unsupported_media_type');
    }
    const noType = new Headers({ origin: SITE, 'content-length': '10' });
    expect(checkWrite({ ...write(), headers: noType })?.reason).toBe('unsupported_media_type');
    const chunked = new Headers({ origin: SITE, 'transfer-encoding': 'chunked', 'content-type': 'text/plain' });
    expect(checkWrite({ ...write(), headers: chunked })?.reason).toBe('unsupported_media_type');
    expect(checkWrite(write({ pathname: '/api/files', headers: { 'content-type': 'multipart/form-data; boundary=x' } }))).toBeNull();
  });

  it('answers both reasons identically: the body carries no reason and no code', () => {
    const crossOrigin = checkWrite(write({ headers: { origin: 'https://evil.example' } }));
    const notJson = checkWrite(write({ headers: { 'content-type': 'text/plain' } }));
    expect(crossOrigin?.reason).not.toBe(notJson?.reason);
    expect(JSON.stringify({ s: crossOrigin?.status, b: crossOrigin?.body })).toBe(JSON.stringify({ s: notJson?.status, b: notJson?.body }));
    expect(Object.keys(crossOrigin!.body)).toEqual(['error']);
    expect(crossOrigin!.body.error).not.toMatch(/_|origin|json|content/i);
  });

  it('needs no type for a write with no body', () => {
    const bodiless = new Headers({ origin: SITE });
    expect(checkWrite({ ...write({ method: 'DELETE' }), headers: bodiless })).toBeNull();
    const zero = new Headers({ origin: SITE, 'content-length': '0' });
    expect(checkWrite({ ...write(), headers: zero })).toBeNull();
  });

  it('leaves reads, cookieless requests and non-API paths alone', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect(checkWrite(write({ method, headers: { origin: 'https://evil.example', 'content-type': 'text/plain' } }))).toBeNull();
    }
    expect(checkWrite(write({ carriesSessionCookie: false, headers: { origin: 'https://evil.example', 'content-type': 'text/plain' } }))).toBeNull();
    expect(checkWrite(write({ pathname: '/projects', headers: { origin: 'https://evil.example' } }))).toBeNull();
    expect(checkWrite(write({ pathname: '/apix', headers: { origin: 'https://evil.example' } }))).toBeNull();
  });

  it('counts the request’s own origin only in the demo copy or when no address is configured', () => {
    const local = 'http://localhost:3300';
    // The real copy with APP_URL set: the request's own origin is not enough.
    expect(checkWrite(write({ requestOrigin: local, headers: { origin: local } }))?.status).toBe(403);
    // The demo copy behind the front door: same APP_URL, and its own origin counts.
    expect(checkWrite(write({ demo: true, requestOrigin: local, headers: { origin: local } }))).toBeNull();
    expect(checkWrite(write({ demo: true, requestOrigin: local, headers: { origin: SITE } }))).toBeNull();
    expect(checkWrite(write({ demo: true, requestOrigin: local, headers: { origin: 'https://evil.example' } }))?.status).toBe(403);
    // A local run with neither address set.
    expect(checkWrite(write({ env: {} as unknown as NodeJS.ProcessEnv, requestOrigin: local, headers: { origin: local } }))).toBeNull();
    expect(checkWrite(write({ env: {} as unknown as NodeJS.ProcessEnv, requestOrigin: local, headers: { origin: 'http://localhost:3999' } }))?.status).toBe(403);
  });

  it('allowedOrigins ignores what is not an http(s) URL', () => {
    expect([...allowedOrigins(SITE, false, { APP_URL: 'not a url', NEXT_PUBLIC_APP_URL: 'javascript:alert(1)' } as unknown as NodeJS.ProcessEnv)]).toEqual([SITE]);
  });
});
