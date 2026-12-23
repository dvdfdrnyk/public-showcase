import { readdirSync, statSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { URL_ROUTES, URL_STATIC_SIBLINGS, checkUrl, decodeSegments, isApiPath } from './url-allowlist';
import { PROJECT_SLUG_MAX, TEXT, isUrlQueryValue, isUrlSegment } from './limits';
import { normalizeSlug } from './slugify';
import { generateUniqueSlug } from '@/models/Project';
import { newCodeId } from './demo-codes';
import { FIRST_PARTY_MODULES } from './modules/registry';
import { DEMO_PROJECTS } from '@/demo/fixtures';

const ID = '0123456789abcdef01234567';

describe('segment kinds: what each generator makes passes, anything else is refused', () => {
  it('objectId: 24 hex digits only', () => {
    expect(isUrlSegment('objectId', ID)).toBe(true);
    expect(isUrlSegment('objectId', ID.toUpperCase())).toBe(true);
    for (const bad of ['', '0123456789abcdef0123456', `${ID}0`, 'g123456789abcdef01234567', 'twelve chars', `${ID.slice(0, 23)}\u0430`]) {
      expect(isUrlSegment('objectId', bad), bad).toBe(false);
    }
  });

  it('projectRef: an id or a slug of lowercase letters, digits and hyphens, at most 240', () => {
    for (const ok of [ID, 'onboarding-redesign', 'project', 'q3-2026-2', 'a', 'x'.repeat(PROJECT_SLUG_MAX), 'legacy--double-', '-']) {
      expect(isUrlSegment('projectRef', ok), ok).toBe(true);
    }
    for (const bad of ['', 'x'.repeat(PROJECT_SLUG_MAX + 1), 'Onboarding', 'with space', 'caf\u00e9', 'p\u0430ge', 'ｆｕｌｌ', 'a.b', 'a_b', 'a/b', '..', '\u0000', 'abc\u202e']) {
      expect(isUrlSegment('projectRef', bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('issueNumber: plain digits from 1 to 2,147,483,647', () => {
    for (const ok of ['1', '42', '2147483647']) expect(isUrlSegment('issueNumber', ok), ok).toBe(true);
    for (const bad of ['0', '01', '-1', '1e3', '0x10', ' 12', '12 ', '2147483648', '99999999999', '１２']) {
      expect(isUrlSegment('issueNumber', bad), bad).toBe(false);
    }
  });

  it('moduleId, codeId, tagSlug, todoId, accountOrEmail', () => {
    expect(isUrlSegment('moduleId', 'org.example.guides')).toBe(true);
    for (const bad of ['guides', 'Org.x', 'org..x', `org.${'x'.repeat(100)}`, 'org.x/../y']) expect(isUrlSegment('moduleId', bad), bad).toBe(false);
    expect(isUrlSegment('codeId', 'abcdefghij234567')).toBe(true);
    for (const bad of ['ABCD', 'a-b', '', 'x'.repeat(41)]) expect(isUrlSegment('codeId', bad), bad).toBe(false);
    expect(isUrlSegment('tagSlug', 'frontend')).toBe(true);
    for (const bad of ['Front End', 'front_end', 'x'.repeat(101), '']) expect(isUrlSegment('tagSlug', bad), bad).toBe(false);
    for (const ok of [ID, '3f2b8c1e-9d4a-4b7e-8f60-2a1c5e9d7b43']) expect(isUrlSegment('todoId', ok), ok).toBe(true);
    for (const bad of ['a b', 'x'.repeat(65), '../x']) expect(isUrlSegment('todoId', bad), bad).toBe(false);
    for (const ok of [ID, 'dana@example.com', 'first.last+tag@mail.example.co.uk']) expect(isUrlSegment('accountOrEmail', ok), ok).toBe(true);
    for (const bad of ['dana', 'a b@example.com', 'dana@exa mple.com', 'a/b@example.com', `${'x'.repeat(65)}@example.com`]) {
      expect(isUrlSegment('accountOrEmail', bad), bad).toBe(false);
    }
  });
});

describe('checkUrl: the first gate, before any route or page code', () => {
  it('passes real URLs', () => {
    for (const [path, query] of [
      ['/projects/onboarding-redesign', '?tab=inbox'],
      [`/projects/${ID}/structure`, ''],
      ['/modules/org.example.guides', ''],
      [`/api/projects/${ID}/inbox/12/context-files`, '?path=docs%2FDaily%20Notes%2Fplan.md'],
      [`/api/projects/onboarding/tags/frontend`, ''],
      [`/api/projects/${ID}/todos/3f2b8c1e-9d4a-4b7e-8f60-2a1c5e9d7b43`, ''],
      [`/api/updates/${ID}/replies/${ID}`, ''],
      [`/api/admin/email-events/dana%40example.com/unsuppress`, ''],
      ['/api/admin/demo-access/abcdefghij234567/swap', ''],
      ['/api/modules/share/7', ''],
      ['/api/modules/seed', ''],
      ['/api/modules/share', ''],
      ['/api/notifications/poll', ''],
      ['/api/projects/import', ''],
      [`/api/machine/projects/${ID}/inbox`, '?state=open&page=2&per_page=100'],
      ['/api/projects', '?status=active&search=caf%C3%A9%20plan&tags=frontend&tags=docs'],
      ['/login', '?return_to=%2Fprojects%2Fabc%3Ftab%3Dinbox&error=session_expired'],
      ['/api/auth/github/callback', '?code=0123456789abcdef0123&state=eyJub25jZSI6IngifQ.c2ln'],
      ['/api/memory/registry', '?file=global%2Fnotes.md&hydrate=0'],
      ['/api/digest', '?date=2026-12-21'],
      ['/_next/static/chunks/app/projects/%5Bid%5D/page-abc.js', ''],
      ['/projects/abc/', ''],
      ['/', ''],
    ] as const) {
      expect(checkUrl(path, query), `${path}${query}`).toBe('ok');
    }
  });

  it('refuses malformed encodings, nul bytes, look-alikes, dot segments, spaces and overlong values', () => {
    for (const [path, query] of [
      ['/projects/%E0%A4%A', ''],
      ['/api/projects/%E0%A4%A', ''],
      ['/projects/%', ''],
      ['/projects/%00', ''],
      ['/projects/p%D0%B0ge', ''], // Cyrillic "а" in a slug
      ['/projects/%EF%BD%86ull', ''], // fullwidth letter
      ['/projects/Onboarding', ''],
      ['/projects/my%20project', ''],
      [`/projects/${'x'.repeat(PROJECT_SLUG_MAX + 1)}`, ''],
      ['/projects/%2e%2e/settings', ''],
      ['/api/projects/../accounts', ''],
      ['/api/projects/x/./tags', ''],
      ['/api/accounts/not-an-id', ''],
      [`/api/accounts/${ID}/pins/nope`, ''],
      ['/api/projects/x/inbox/1e3', ''],
      ['/api/projects/x/inbox/0', ''],
      ['/api/projects/x/tags/Front%20End', ''],
      ['/api/modules/Guides', ''],
      ['/api/modules/share/abc', ''],
      ['/api/notifications/zzz/read', ''],
      ['/api/updates/zzz', ''],
      ['/api/files/zzz', ''],
      ['/api/admin/demo-access/ABCD/swap', ''],
      ['/api/admin/email-events/not%20an%20email/unsuppress', ''],
      ['/modules/x', ''],
      ['/api/projects', '?status=Active!'],
      ['/api/projects/x/inbox', '?page=1e3'],
      ['/api/projects/x/inbox', '?page=%E0%A4%A'],
      ['/api/projects/x/repo/file', '?path=docs%5Cevil.md'],
      ['/api/projects/x/repo/file', '?path=a%00b.md'],
      ['/api/projects/x/repo/file', '?path=a%E2%80%AEb.md'],
      ['/api/projects/x/repo/file', `?path=${'p'.repeat(1025)}`],
      ['/login', '?return_to=%2Fprojects%2F%3Cscript%3E'],
      ['/api/digest', '?date=21-12-2026'],
      ['/api/projects', '?search=bell%07'],
    ] as const) {
      expect(checkUrl(path, query), `${path}${query}`).toBe('refused');
    }
  });

  it('decodes each segment once, so an encoded slash is a character, not a separator', () => {
    expect(decodeSegments('/api/projects/a%2Fb')).toEqual(['api', 'projects', 'a/b']);
    expect(checkUrl('/api/projects/a%2Fb', '')).toBe('refused');
  });

  it('API paths are told apart from pages', () => {
    expect(isApiPath('/api/projects')).toBe(true);
    expect(isApiPath('/api')).toBe(true);
    expect(isApiPath('/apiary')).toBe(false);
    expect(isApiPath('/projects/x')).toBe(false);
  });

  it('each query cap is the same constant its field and route use', () => {
    expect(isUrlQueryValue('search', 's'.repeat(TEXT.search))).toBe(true);
    expect(isUrlQueryValue('search', 's'.repeat(TEXT.search + 1))).toBe(false);
    expect(isUrlQueryValue('file', 'f'.repeat(TEXT.registryFile))).toBe(true);
    expect(isUrlQueryValue('file', 'f'.repeat(TEXT.registryFile + 1))).toBe(false);
    expect(isUrlQueryValue('target', 't'.repeat(TEXT.contextPath))).toBe(true);
    expect(isUrlQueryValue('target', 't'.repeat(TEXT.contextPath + 1))).toBe(false);
    expect(isUrlQueryValue('path', 'p'.repeat(TEXT.repoPath))).toBe(true);
    expect(isUrlQueryValue('path', 'p'.repeat(TEXT.repoPath + 1))).toBe(false);
    expect(isUrlQueryValue('return_to', '/' + 'r'.repeat(TEXT.url - 1))).toBe(true);
    expect(isUrlQueryValue('return_to', '/' + 'r'.repeat(TEXT.url))).toBe(false);
    expect(isUrlQueryValue('recipient', 'e'.repeat(TEXT.email))).toBe(true);
    expect(isUrlQueryValue('recipient', 'e'.repeat(TEXT.email + 1))).toBe(false);
    expect(isUrlQueryValue('tags', 'frontend')).toBe(true);
    expect(isUrlQueryValue('tags', 'Front End')).toBe(false);
    // The segment patterns carry the same numbers as the constants.
    expect(isUrlSegment('projectRef', 'x'.repeat(PROJECT_SLUG_MAX))).toBe(true);
    expect(isUrlSegment('moduleId', `a.${'b'.repeat(TEXT.moduleId - 2)}`)).toBe(true);
    expect(isUrlSegment('moduleId', `a.${'b'.repeat(TEXT.moduleId - 1)}`)).toBe(false);
  });

  it('an empty value is treated as absent', () => {
    expect(checkUrl('/projects/abc', '?tab=')).toBe('ok');
    expect(checkUrl('/api/projects/x/inbox', '?page=&per_page=')).toBe('ok');
  });

  it('names the app does not read pass untouched (Next.js internals included)', () => {
    expect(isUrlQueryValue('_rsc', 'anything goes \u0000')).toBe(true);
    expect(checkUrl('/projects/abc', '?_rsc=1x9z')).toBe('ok');
  });
});

describe('the route table covers every dynamic route in src/app', () => {
  const appDir = path.join(process.cwd(), 'src', 'app');

  /** Every route and page folder path under src/app, route groups removed. */
  function routes(dir: string, prefix: string[] = []): string[][] {
    const out: string[][] = [];
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) {
        const next = name.startsWith('(') && name.endsWith(')') ? prefix : [...prefix, name];
        out.push(...routes(full, next));
      } else if (name === 'route.ts' || name === 'page.tsx') {
        out.push(prefix);
      }
    }
    return out;
  }

  const all = routes(appDir);
  const dynamic = all.filter((segments) => segments.some((s) => s.startsWith('[')));

  it('finds the dynamic routes', () => {
    expect(dynamic.length).toBeGreaterThan(50);
  });

  it('every dynamic segment of every route sits in a dynamic position of some pattern', () => {
    const patterns = URL_ROUTES.map((r) => {
      const tokens = r.split('/').slice(1);
      const deep = tokens.at(-1) === '**';
      return { tokens: deep ? tokens.slice(0, -1) : tokens, deep };
    });
    for (const route of dynamic) {
      const covered = patterns.some(({ tokens, deep }) => {
        if (deep ? route.length <= tokens.length : route.length !== tokens.length) return false;
        for (let i = 0; i < route.length; i++) {
          const dynamicHere = route[i].startsWith('[');
          if (i >= tokens.length) {
            if (dynamicHere) return false; // a deeper dynamic segment the pattern doesn't check
            continue;
          }
          if (dynamicHere !== tokens[i].startsWith(':')) return false;
          if (!dynamicHere && tokens[i] !== route[i]) return false;
        }
        return true;
      });
      expect(covered, `/${route.join('/')}`).toBe(true);
    }
  });

  it('every literal route beside a dynamic one is a listed static sibling', () => {
    const byParent = new Map<string, Set<string>>();
    for (const route of all) {
      for (let i = 0; i < route.length; i++) {
        const parent = '/' + route.slice(0, i).join('/');
        if (!byParent.has(parent)) byParent.set(parent, new Set());
        byParent.get(parent)!.add(route[i]);
      }
    }
    for (const [parent, children] of byParent) {
      if (![...children].some((c) => c.startsWith('['))) continue;
      for (const child of children) {
        if (child.startsWith('[')) continue;
        expect(URL_STATIC_SIBLINGS[parent] ?? [], `${parent}/${child}`).toContain(child);
      }
    }
  });
});

describe('every generator only makes values its URL accepts', () => {
  it('project slugs from any title, with the collision suffix', async () => {
    const titles = ['Onboarding Redesign', 'Café — Ünïcödé', '漢字のタイトル', '!!!', '  spaced   out  ', 'Q3/2026 plan (v2)', 'x'.repeat(200), 'Emoji 🚀 launch'];
    for (const title of titles) {
      const slug = await generateUniqueSlug(title, async () => false);
      expect(isUrlSegment('projectRef', slug), `${title} -> ${slug}`).toBe(true);
      const suffixed = await generateUniqueSlug(title, async (c) => !c.endsWith('-12'));
      expect(isUrlSegment('projectRef', suffixed), suffixed).toBe(true);
    }
  });

  it('tag slugs from any label (labels are at most 40, or 50 before)', () => {
    for (const label of ['Front End', 'R&D team', 'ünïcödé', 'x'.repeat(50), 'a-b c']) {
      const slug = normalizeSlug(label);
      if (slug) expect(isUrlSegment('tagSlug', slug), slug).toBe(true);
    }
  });

  it('demo fixtures: every project slug and tag slug', () => {
    for (const project of DEMO_PROJECTS) {
      expect(isUrlSegment('projectRef', project.slug), project.slug).toBe(true);
      for (const tag of project.tags) expect(isUrlSegment('tagSlug', tag.slug), tag.slug).toBe(true);
    }
  });

  it('access code ids and first-party module ids', () => {
    for (let i = 0; i < 200; i++) expect(isUrlSegment('codeId', newCodeId())).toBe(true);
    for (const mod of FIRST_PARTY_MODULES) expect(isUrlSegment('moduleId', mod.id), mod.id).toBe(true);
  });
});
