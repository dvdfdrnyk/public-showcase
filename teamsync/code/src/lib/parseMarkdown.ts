import { normalizeSlug } from './slugify';
import { parseTodoMarkdown } from './parseTodoMarkdown';
import type { ParsedTodoGroup } from './parseTodoMarkdown';
export type { ParsedTodoChild, ParsedTodoGroup } from './parseTodoMarkdown';

export interface ParsedFields {
  title: string;
  description: string;
  body: string;
  tags: string[];
  paths: string[];
  todoGroups: ParsedTodoGroup[];
}

const TAGS_ALIASES  = new Set(['tags', 'labels', 'categories']);
const PATHS_ALIASES = new Set(['paths', 'files', 'directories', 'locations']);
const DESC_ALIASES  = new Set(['description', 'overview', 'about', 'summary']);
const BODY_ALIASES  = new Set(['body', 'details', 'notes', 'context', 'background']);

export function parseMarkdown(text: string): ParsedFields {
  const lines = text.split(/\r?\n/);
  const result: ParsedFields = { title: '', description: '', body: '', tags: [], paths: [], todoGroups: [] };

  type SectionKey = 'description' | 'body' | 'tags' | 'paths';
  let currentSection: SectionKey | null = null;
  let currentLines: string[] = [];
  let titleFound = false;
  let descFilled = false;
  // Lines between title and first ## heading → implicit description
  let afterTitleLines: string[] = [];
  let inAfterTitle = false;

  function flushSection(): void {
    if (!currentSection) {
      currentLines = [];
      return;
    }
    const content = currentLines.join('\n').trim();
    switch (currentSection) {
      case 'tags':
        result.tags = parseTagLines(currentLines);
        break;
      case 'paths':
        result.paths = parsePathLines(currentLines);
        break;
      case 'description':
        result.description = content;
        descFilled = true;
        break;
      case 'body':
        result.body = result.body ? result.body + '\n\n' + content : content;
        break;
    }
    currentLines = [];
    currentSection = null;
  }

  function flushAfterTitle(): void {
    if (!inAfterTitle) return;
    inAfterTitle = false;
    const content = afterTitleLines.join('\n').trim();
    if (content && !descFilled) {
      result.description = content;
      descFilled = true;
    }
    afterTitleLines = [];
  }

  for (const line of lines) {
    // First # heading → title
    if (/^# /.test(line) && !titleFound) {
      result.title = line.slice(2).trim();
      titleFound = true;
      inAfterTitle = true;
      continue;
    }

    // Skip everything before the first # heading
    if (!titleFound) continue;

    // ## heading → determine which section
    if (/^## /.test(line)) {
      flushAfterTitle();
      flushSection();
      const heading = line.slice(3).trim().toLowerCase();
      if (TAGS_ALIASES.has(heading)) {
        currentSection = 'tags';
      } else if (PATHS_ALIASES.has(heading)) {
        currentSection = 'paths';
      } else if (DESC_ALIASES.has(heading)) {
        if (!descFilled) {
          currentSection = 'description';
        } else {
          // Description already filled — treat as body, preserve heading
          currentSection = 'body';
          currentLines.push(line);
        }
      } else if (BODY_ALIASES.has(heading)) {
        currentSection = 'body';
        // Don't include generic body alias heading in body content
      } else {
        // Unrecognised sections go to body with heading preserved so they
        // appear as collapsible groups. extractTodoGroups handles decomposition
        // of container sections (## that contains ### children).
        currentSection = 'body';
        currentLines.push(line);
      }
      continue;
    }

    // ### and deeper → pass through with heading intact
    if (/^#{3,} /.test(line)) {
      if (inAfterTitle) {
        afterTitleLines.push(line);
      } else if (currentSection) {
        currentLines.push(line);
      }
      continue;
    }

    // Regular content line
    if (inAfterTitle) {
      afterTitleLines.push(line);
    } else if (currentSection) {
      currentLines.push(line);
    }
  }

  flushAfterTitle();
  flushSection();

  // Delegate todo extraction to parseTodoMarkdown so filtering rules
  // (checkbox required, empty sections skipped) apply consistently.
  result.todoGroups = parseTodoMarkdown(result.body);

  return result;
}

function parseTagLines(lines: string[]): string[] {
  const tags: string[] = [];
  for (const line of lines) {
    const stripped = line.replace(/^[-*]\s*/, '').trim();
    if (!stripped) continue;
    if (stripped.includes(',')) {
      for (const segment of stripped.split(',')) {
        const label = segment.trim();
        if (label && normalizeSlug(label) !== '') tags.push(label);
      }
    } else {
      if (normalizeSlug(stripped) !== '') tags.push(stripped);
    }
  }
  return tags;
}

function parsePathLines(lines: string[]): string[] {
  return lines
    .map((l) => l.replace(/^[-*]\s*/, '').trim())
    .filter((l) => l.length > 0);
}
