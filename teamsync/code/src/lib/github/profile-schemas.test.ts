import { describe, it, expect } from 'vitest';
import {
  classifyFile,
  matchesAnyIgnorePattern,
  isAllowedFile,
  RENDERABLE_EXTENSIONLESS_NAMES,
  ALLOWED_FILE_EXTENSIONS,
} from './profile-schemas';

/**
 * Unit tests for the 3-tier file classifier (Phase 16 follow-up,
 * `.planning/PHASE-16-FILE-VISIBILITY-FEATURE-2026-05-26.md` Task A).
 *
 * The Task A code shipped on commit 17bb029; these tests retroactively
 * pin its behavior contract per the spec's acceptance criteria.
 *
 * Pure-function module — no DB or filesystem setup needed.
 */

describe('classifyFile — Tier 1 (renderable, extension-based)', () => {
  it('classifies a markdown file under a folder as renderable', () => {
    expect(classifyFile('docs/README.md', [])).toBe('renderable');
  });

  it('classifies a top-level README.md as renderable', () => {
    expect(classifyFile('README.md', [])).toBe('renderable');
  });

  it('classifies a .ts source file as renderable', () => {
    expect(classifyFile('src/lib/foo.ts', [])).toBe('renderable');
  });

  it('classifies a .mdx file (added 2026-05-26) as renderable', () => {
    expect(classifyFile('docs/page.mdx', [])).toBe('renderable');
  });

  it('classifies a .sh shell script (added 2026-05-26) as renderable', () => {
    expect(classifyFile('scripts/deploy.sh', [])).toBe('renderable');
  });

  it('classifies a .toml file (added 2026-05-26) as renderable', () => {
    expect(classifyFile('Cargo.toml', [])).toBe('renderable');
  });

  it('classifies a .lock file (added 2026-05-26) as renderable', () => {
    expect(classifyFile('Cargo.lock', [])).toBe('renderable');
  });

  it('classifies a .jsonl file (added 2026-07-07 E-07) as renderable', () => {
    // GSD ships JSON-lines state/graph files under .planning/graphs/ etc.;
    // without .jsonl in the allowlist they rendered grayed/non-clickable.
    expect(classifyFile('.planning/graphs/knowledge.jsonl', [])).toBe('renderable');
    expect(classifyFile('data/events.jsonl', [])).toBe('renderable');
  });

  it('is case-insensitive on the extension', () => {
    // The classifier lowercases before matching; .MD == .md.
    expect(classifyFile('docs/README.MD', [])).toBe('renderable');
  });
});

describe('classifyFile — Tier 1 (renderable, extensionless basename)', () => {
  it('classifies Dockerfile as renderable', () => {
    expect(classifyFile('Dockerfile', [])).toBe('renderable');
  });

  it('classifies a nested Dockerfile (path with prefix) as renderable', () => {
    expect(classifyFile('infra/docker/Dockerfile', [])).toBe('renderable');
  });

  it('classifies .gitignore as renderable', () => {
    expect(classifyFile('.gitignore', [])).toBe('renderable');
  });

  it('classifies Makefile as renderable', () => {
    expect(classifyFile('Makefile', [])).toBe('renderable');
  });

  it('classifies .env.example as renderable but NOT .env (secrets)', () => {
    expect(classifyFile('.env.example', [])).toBe('renderable');
    // .env is intentionally absent from the renderable set.
    expect(classifyFile('.env', [])).toBe('grayed');
  });
});

describe('classifyFile — Tier 2 (grayed, fallthrough)', () => {
  it('classifies an image as grayed', () => {
    expect(classifyFile('docs/logo.png', [])).toBe('grayed');
  });

  it('classifies an SVG as grayed (operator decision: XML inline-render rarely useful)', () => {
    expect(classifyFile('icon.svg', [])).toBe('grayed');
  });

  it('classifies a PDF as grayed', () => {
    expect(classifyFile('docs/manual.pdf', [])).toBe('grayed');
  });

  it('classifies a binary executable as grayed', () => {
    expect(classifyFile('bin/foo.exe', [])).toBe('grayed');
  });

  it('classifies an unrecognized extensionless file as grayed', () => {
    expect(classifyFile('LICENSE', [])).toBe('grayed');
  });
});

describe('classifyFile — Tier 3 (hidden, ignore[] patterns)', () => {
  it('classifies a file under node_modules/ as hidden when the folder is in ignore[]', () => {
    expect(classifyFile('node_modules/foo/package.json', ['node_modules/'])).toBe(
      'hidden',
    );
  });

  it('honors ignore[] entries without trailing slash', () => {
    expect(classifyFile('node_modules/foo/package.json', ['node_modules'])).toBe(
      'hidden',
    );
  });

  it('hides exact-path matches in ignore[]', () => {
    expect(classifyFile('dist/bundle.js', ['dist/bundle.js'])).toBe('hidden');
  });

  it('does NOT hide a file whose path merely shares a prefix substring with an ignored folder', () => {
    // Boundary safety: `node_modules2/` should not be hidden by `node_modules/`.
    expect(classifyFile('node_modules2/foo.js', ['node_modules/'])).toBe(
      'renderable',
    );
  });

  it('hidden tier takes precedence over renderable tier', () => {
    // A renderable-extension file inside an ignored folder is still hidden.
    expect(classifyFile('node_modules/foo/README.md', ['node_modules/'])).toBe(
      'hidden',
    );
  });
});

describe('matchesAnyIgnorePattern — helper directly', () => {
  it('returns false for empty pattern list', () => {
    expect(matchesAnyIgnorePattern('any/path.ts', [])).toBe(false);
  });

  it('ignores empty-string patterns', () => {
    expect(matchesAnyIgnorePattern('any/path.ts', [''])).toBe(false);
  });

  it('matches a folder prefix', () => {
    expect(matchesAnyIgnorePattern('build/output.js', ['build/'])).toBe(true);
  });

  it('matches an exact file path', () => {
    expect(matchesAnyIgnorePattern('dist/bundle.js', ['dist/bundle.js'])).toBe(
      true,
    );
  });
});

describe('isAllowedFile — back-compat shim', () => {
  it('returns true for a renderable markdown file', () => {
    expect(isAllowedFile('docs/README.md')).toBe(true);
  });

  it('returns false for a grayed image file', () => {
    expect(isAllowedFile('docs/logo.png')).toBe(false);
  });

  it('returns true for an extensionless renderable name (Dockerfile)', () => {
    expect(isAllowedFile('Dockerfile')).toBe(true);
  });

  it('is equivalent to classifyFile(path, []) === "renderable"', () => {
    const samples = [
      'README.md',
      'docs/logo.png',
      'Dockerfile',
      'src/app.ts',
      'icon.svg',
      '.gitignore',
      'LICENSE',
    ];
    for (const p of samples) {
      expect(isAllowedFile(p)).toBe(classifyFile(p, []) === 'renderable');
    }
  });
});

describe('module exports', () => {
  it('exports the 2026-05-26 file-visibility feature additions in ALLOWED_FILE_EXTENSIONS', () => {
    const required = ['.mdx', '.sh', '.bash', '.zsh', '.toml', '.ini', '.xml', '.conf', '.lock'];
    for (const ext of required) {
      expect(ALLOWED_FILE_EXTENSIONS).toContain(ext);
    }
  });

  it('exports the 2026-07-07 E-07 .jsonl addition in ALLOWED_FILE_EXTENSIONS', () => {
    expect(ALLOWED_FILE_EXTENSIONS).toContain('.jsonl');
  });

  it('exports the dotfile/Dockerfile-style renderable basenames', () => {
    expect(RENDERABLE_EXTENSIONLESS_NAMES.has('Dockerfile')).toBe(true);
    expect(RENDERABLE_EXTENSIONLESS_NAMES.has('.gitignore')).toBe(true);
    expect(RENDERABLE_EXTENSIONLESS_NAMES.has('.env.example')).toBe(true);
    // Negative — .env must NOT be in the set (secrets file).
    expect(RENDERABLE_EXTENSIONLESS_NAMES.has('.env')).toBe(false);
  });
});
