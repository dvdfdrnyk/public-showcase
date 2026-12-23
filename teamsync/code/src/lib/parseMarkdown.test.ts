import { describe, it, expect } from 'vitest';
import { parseMarkdown } from './parseMarkdown';

describe('parseMarkdown', () => {
  // MIMP-02: # heading → title
  describe('title extraction', () => {
    it('extracts the first # heading as the title', () => {
      const result = parseMarkdown('# My Project\n## Description\nhello');
      expect(result.title).toBe('My Project');
    });

    it('returns empty string for title when no # heading is present', () => {
      const result = parseMarkdown('## Description\nhello');
      expect(result.title).toBe('');
    });

    it('ignores a second # heading', () => {
      const result = parseMarkdown('# First\n# Second');
      expect(result.title).toBe('First');
    });

    it('ignores content before the first # heading', () => {
      const result = parseMarkdown('Some preamble\n\n# Real Title\n## Description\nhello');
      expect(result.title).toBe('Real Title');
      expect(result.description).toBe('hello');
    });
  });

  // MIMP-03: first ## → description (named + positional)
  describe('description extraction', () => {
    it('maps ## Description to description field', () => {
      const result = parseMarkdown('# P\n## Description\nmy desc');
      expect(result.description).toBe('my desc');
    });

    it('matches Description alias case-insensitively', () => {
      const result = parseMarkdown('# P\n## DESCRIPTION\ncontent');
      expect(result.description).toBe('content');
    });

    it('maps ## Overview to description', () => {
      const result = parseMarkdown('# P\n## Overview\noverview content');
      expect(result.description).toBe('overview content');
    });

    it('maps ## About to description', () => {
      const result = parseMarkdown('# P\n## About\nabout content');
      expect(result.description).toBe('about content');
    });

    it('maps ## Summary to description', () => {
      const result = parseMarkdown('# P\n## Summary\nsummary content');
      expect(result.description).toBe('summary content');
    });

    it('unrecognised ## sections go to body, not description', () => {
      const result = parseMarkdown('# P\n## Random Section\nfallback description');
      expect(result.description).toBe('');
      expect(result.body).toBe('## Random Section\nfallback description');
    });

    it('named description is unaffected by subsequent unrecognised sections', () => {
      const result = parseMarkdown('# P\n## Description\nfirst\n## Random\nsecond');
      expect(result.description).toBe('first');
      expect(result.body).toBe('## Random\nsecond');
    });
  });

  // MIMP-04: body, tags, paths mapping
  describe('body extraction', () => {
    it('maps ## Body to body field', () => {
      const result = parseMarkdown('# P\n## Body\nbody content');
      expect(result.body).toBe('body content');
    });

    it('maps ## Details to body', () => {
      const result = parseMarkdown('# P\n## Details\ndetails content');
      expect(result.body).toBe('details content');
    });

    it('maps ## Notes to body', () => {
      const result = parseMarkdown('# P\n## Notes\nnotes content');
      expect(result.body).toBe('notes content');
    });

    it('maps ## Context to body', () => {
      const result = parseMarkdown('# P\n## Context\ncontext content');
      expect(result.body).toBe('context content');
    });

    it('maps ## Background to body', () => {
      const result = parseMarkdown('# P\n## Background\nbg content');
      expect(result.body).toBe('bg content');
    });

    it('multiple unrecognised ## sections all go to body with headings preserved', () => {
      const result = parseMarkdown('# P\n## Foo\nfirst\n## Bar\nsecond');
      expect(result.description).toBe('');
      expect(result.body).toContain('## Foo');
      expect(result.body).toContain('first');
      expect(result.body).toContain('## Bar');
      expect(result.body).toContain('second');
    });

    it('three unrecognised sections all preserved in body', () => {
      const result = parseMarkdown('# P\n## Foo\nfirst\n## Bar\nsecond\n## Baz\nthird');
      expect(result.description).toBe('');
      expect(result.body).toContain('## Foo');
      expect(result.body).toContain('## Bar');
      expect(result.body).toContain('## Baz');
    });

    it('passes ### sub-headings through as body content', () => {
      const result = parseMarkdown('# P\n## Body\n### Sub\ncontent');
      expect(result.body).toContain('### Sub');
      expect(result.body).toContain('content');
    });
  });

  describe('tags extraction', () => {
    it('maps ## Tags to tags field', () => {
      const result = parseMarkdown('# P\n## Tags\nbackend');
      expect(result.tags).toEqual(['backend']);
    });

    it('maps ## Labels to tags field', () => {
      const result = parseMarkdown('# P\n## Labels\nfrontend');
      expect(result.tags).toEqual(['frontend']);
    });

    it('maps ## Categories to tags field', () => {
      const result = parseMarkdown('# P\n## Categories\ninternal');
      expect(result.tags).toEqual(['internal']);
    });

    it('parses comma-separated tags from a single line', () => {
      const result = parseMarkdown('# P\n## Tags\nbackend, typescript, internal-tools');
      expect(result.tags).toEqual(['backend', 'typescript', 'internal-tools']);
    });

    it('parses bullet-prefixed tags', () => {
      const result = parseMarkdown('# P\n## Tags\n- backend\n* typescript\nplain');
      expect(result.tags).toEqual(['backend', 'typescript', 'plain']);
    });

    it('handles mixed comma and bullet format', () => {
      const result = parseMarkdown('# P\n## Tags\n- backend, typescript\n* react');
      expect(result.tags).toEqual(['backend', 'typescript', 'react']);
    });

    it('skips empty tag entries', () => {
      const result = parseMarkdown('# P\n## Tags\nbackend\n\ntypescript');
      expect(result.tags).toEqual(['backend', 'typescript']);
    });

    it('filters tags whose normalised slug is empty', () => {
      const result = parseMarkdown('# P\n## Tags\n!!!\nvalid-tag');
      expect(result.tags).toEqual(['valid-tag']);
    });

    it('NEVER fills tags from an unrecognised section', () => {
      // Unrecognised sections go to body — comma content is not parsed as tags
      const result = parseMarkdown('# P\n## Random\nsome, content');
      expect(result.tags).toEqual([]);
      expect(result.description).toBe('');
      expect(result.body).toBe('## Random\nsome, content');
    });
  });

  describe('paths extraction', () => {
    it('maps ## Paths to paths field', () => {
      const result = parseMarkdown('# P\n## Paths\n/src/app');
      expect(result.paths).toEqual(['/src/app']);
    });

    it('maps ## Files to paths field', () => {
      const result = parseMarkdown('# P\n## Files\n/src/lib');
      expect(result.paths).toEqual(['/src/lib']);
    });

    it('maps ## Directories to paths field', () => {
      const result = parseMarkdown('# P\n## Directories\n/code');
      expect(result.paths).toEqual(['/code']);
    });

    it('maps ## Locations to paths field', () => {
      const result = parseMarkdown('# P\n## Locations\n/home/user');
      expect(result.paths).toEqual(['/home/user']);
    });

    it('strips bullet prefixes from path lines', () => {
      const result = parseMarkdown('# P\n## Paths\n- /src/app\n* /src/lib\n/plain');
      expect(result.paths).toEqual(['/src/app', '/src/lib', '/plain']);
    });

    it('skips blank path lines', () => {
      const result = parseMarkdown('# P\n## Paths\n/src/app\n\n/src/lib');
      expect(result.paths).toEqual(['/src/app', '/src/lib']);
    });

    it('NEVER fills paths via positional fallback', () => {
      const result = parseMarkdown('# P\n## Unknown\n/src/app');
      expect(result.paths).toEqual([]);
    });
  });

  describe('todoGroups extraction', () => {
    it('leaf ## section produces a flat group with subtodos', () => {
      // Checkbox-required contract: only `- [ ]` list items become subtodos;
      // plain prose lines under the heading (e.g. "body line") are ignored.
      const result = parseMarkdown(
        '# P\n## Description\nA desc.\n## Summary\nbody line\n- [ ] item 1\n## About\n- [ ] item 2',
      );
      expect(result.todoGroups).toEqual([
        { text: 'Summary', subtodos: ['item 1'] },
        { text: 'About', subtodos: ['item 2'] },
      ]);
    });

    it('container ## section (has ### children) produces parent group with children array', () => {
      const md = [
        '# Project',
        '## Overview',
        'A description.',
        '## Phase Details',
        '### Phase 1: Foundation',
        '- [ ] Plan A',
        '- [ ] Plan B',
        '### Phase 2: Features',
        '- [ ] Plan C',
      ].join('\n');
      const result = parseMarkdown(md);
      expect(result.description).toBe('A description.');
      expect(result.todoGroups).toEqual([
        {
          text: 'Phase Details',
          subtodos: [],
          children: [
            { text: 'Phase 1: Foundation', subtodos: ['Plan A', 'Plan B'] },
            { text: 'Phase 2: Features', subtodos: ['Plan C'] },
          ],
        },
      ]);
    });

    it('returns empty todoGroups when body has no headings', () => {
      const result = parseMarkdown('# P\n## Body\njust plain text');
      expect(result.todoGroups).toEqual([]);
    });

    it('mixed leaf and container groups in same document', () => {
      const md = [
        '# P',
        '## Description',
        'desc',
        '## Phases',
        '- [ ] phase one',
        '- [ ] phase two',
        '## Phase Details',
        '### Phase 1',
        '- [ ] task a',
        '## Progress',
        'some notes',
      ].join('\n');
      const result = parseMarkdown(md);
      // `Progress` is intentionally absent: under the checkbox-required contract,
      // a ## group with only prose (no checkbox list items) is not a todo group.
      expect(result.todoGroups).toEqual([
        { text: 'Phases', subtodos: ['phase one', 'phase two'] },
        {
          text: 'Phase Details',
          subtodos: [],
          children: [{ text: 'Phase 1', subtodos: ['task a'] }],
        },
      ]);
    });
  });

  describe('full document parsing', () => {
    it('parses a complete document with all sections', () => {
      const md = [
        '# Dashboard Overhaul',
        '',
        '## Description',
        'Rebuild the main dashboard for clarity.',
        '',
        '## Body',
        'Extended context about the work.',
        '',
        '## Tags',
        'frontend, typescript',
        '- react',
        '',
        '## Paths',
        '- /src/app/dashboard',
        '/src/components/Dashboard.tsx',
      ].join('\n');

      const result = parseMarkdown(md);
      expect(result.title).toBe('Dashboard Overhaul');
      expect(result.description).toBe('Rebuild the main dashboard for clarity.');
      expect(result.body).toBe('Extended context about the work.');
      expect(result.tags).toEqual(['frontend', 'typescript', 'react']);
      expect(result.paths).toEqual(['/src/app/dashboard', '/src/components/Dashboard.tsx']);
    });

    it('returns all-empty result for empty string', () => {
      const result = parseMarkdown('');
      expect(result).toEqual({ title: '', description: '', body: '', tags: [], paths: [], todoGroups: [] });
    });

    it('handles CRLF line endings', () => {
      const result = parseMarkdown('# P\r\n## Description\r\nhello');
      expect(result.title).toBe('P');
      expect(result.description).toBe('hello');
    });
  });
});
