export interface ParsedTodoChild {
  text: string;
  subtodos: string[];
}

export interface ParsedTodoGroup {
  text: string;
  subtodos: string[];
  children?: ParsedTodoChild[];
}

/**
 * Parse a markdown string into a flat list of todo groups with optional subtodos.
 *
 * Supported formats:
 *
 * 1. List format (primary):
 *    - [ ] Top-level task
 *      - [ ] Subtask (2+ leading spaces)
 *    - Another task
 *
 * 2. Heading format:
 *    # Top-level task
 *    ## Subtask
 *    ## Another subtask
 *    # Next task
 *
 * 3. Structured format (headings + checkbox list items):
 *    ## Group heading
 *    - [ ] Item
 *    ### Child heading
 *    - [ ] Nested item
 *
 * Checkboxes ([ ] / [x]) are stripped; completion state from file is ignored
 * (all imported tasks start as incomplete).
 *
 * Filtering rules:
 * - List format: only items whose line (or a sub-item line) contains checkbox syntax
 * - Heading format: only groups that have at least one ## subtask
 * - Structured format: only groups/children that contain at least one checkbox item
 */
export function parseTodoMarkdown(content: string): ParsedTodoGroup[] {
  const lines = content.split('\n').map((l) => l.trimEnd());

  const hasCheckboxItems = lines.some((l) => /^\s*[-*+]\s+\[[ xX]?\]/.test(l));
  const hasHeadings = lines.some((l) => /^#{1,3}\s/.test(l));

  // Structured format: headings used as group/child titles, checkbox list items
  // as the actual todos. Only include groups/children that have checkbox items.
  if (hasHeadings && hasCheckboxItems) {
    return parseStructuredFormat(lines);
  }

  // Heading-only format: # = task title, ## = subtask title, no checkbox syntax.
  // Only keep groups that have at least one ## subtask.
  if (hasHeadings) {
    return parseHeadingFormat(lines);
  }

  // Pure list format: checkbox syntax required on item or a sub-item line.
  return parseListFormat(lines);
}

// Matches [ ], [], [x], [X], [ x], [ x ] — all valid checkbox forms
const CHECKBOX_RE = /\[[ xX]?\]/;

function stripCheckbox(text: string): string {
  return text.replace(/^\[[ xX]\]\s*/, '').trim();
}

/**
 * Structured format: ## headings become groups, ### headings become child groups,
 * checkbox list items under each heading become subtodos. Groups/children that
 * contain no checkbox items are silently skipped.
 */
function parseStructuredFormat(lines: string[]): ParsedTodoGroup[] {
  interface RawChild { text: string; items: string[]; hasCheckbox: boolean }
  interface RawGroup {
    text: string;
    flatItems: string[];
    children: RawChild[];
    isContainer: boolean;
    hasCheckbox: boolean;
  }

  const groups: RawGroup[] = [];
  let currentGroup: RawGroup | null = null;
  let currentChild: RawChild | null = null;

  function flushChild() {
    if (currentChild && currentGroup) {
      currentGroup.children.push(currentChild);
      currentGroup.isContainer = true;
    }
    currentChild = null;
  }

  function flushGroup() {
    flushChild();
    if (currentGroup) groups.push(currentGroup);
    currentGroup = null;
  }

  for (const line of lines) {
    // Determine heading level — match the minimum level present as groups
    const h2 = line.match(/^## (.+)/);
    const h3 = line.match(/^### (.+)/);
    const h1 = !h2 && !h3 && line.match(/^# (.+)/);
    const listItem = line.match(/^\s*[-*+]\s+(.+)/);

    if (h2 || h1) {
      flushGroup();
      const heading = (h2 ? h2[1] : (h1 as RegExpMatchArray)[1]).trim();
      currentGroup = { text: heading, flatItems: [], children: [], isContainer: false, hasCheckbox: false };
    } else if (h3 && currentGroup) {
      flushChild();
      currentChild = { text: h3[1].trim(), items: [], hasCheckbox: false };
    } else if (listItem && currentGroup) {
      const hasCheckbox = CHECKBOX_RE.test(line);
      const text = stripCheckbox(listItem[1]);
      if (!text) continue;
      if (currentChild) {
        currentChild.items.push(text);
        if (hasCheckbox) { currentChild.hasCheckbox = true; currentGroup.hasCheckbox = true; }
      } else {
        currentGroup.flatItems.push(text);
        if (hasCheckbox) currentGroup.hasCheckbox = true;
      }
    }
  }

  flushGroup();

  return groups
    .filter((g) => g.hasCheckbox)
    .map((g) => {
      if (g.isContainer) {
        return {
          text: g.text,
          subtodos: [],
          children: g.children
            .filter((c) => c.hasCheckbox)
            .map((c) => ({ text: c.text, subtodos: c.items })),
        };
      }
      return { text: g.text, subtodos: g.flatItems };
    });
}

function parseListFormat(lines: string[]): ParsedTodoGroup[] {
  const todos: ParsedTodoGroup[] = [];
  let current: ParsedTodoGroup | null = null;
  // true when the current group or any of its sub-items has checkbox syntax
  let currentHasCheckbox = false;

  for (const line of lines) {
    if (!line.trim()) continue;

    // Top-level item: starts with - or * with 0–1 leading spaces
    const topMatch = line.match(/^[ ]?[-*+]\s+(.+)/);
    // Subtodo: starts with 2+ leading spaces then - or *
    const subMatch = line.match(/^\s{2,}[-*+]\s+(.+)/);

    if (topMatch && !line.match(/^\s{2}/)) {
      if (current && currentHasCheckbox) todos.push(current);
      current = { text: stripCheckbox(topMatch[1].trim()), subtodos: [] };
      currentHasCheckbox = CHECKBOX_RE.test(line);
    } else if (subMatch && current) {
      const subText = stripCheckbox(subMatch[1].trim());
      if (subText) {
        current.subtodos.push(subText);
        if (CHECKBOX_RE.test(line)) currentHasCheckbox = true;
      }
    }
  }

  if (current && currentHasCheckbox) todos.push(current);
  return todos.filter((t) => t.text);
}

function parseHeadingFormat(lines: string[]): ParsedTodoGroup[] {
  const todos: ParsedTodoGroup[] = [];
  let current: ParsedTodoGroup | null = null;

  for (const line of lines) {
    if (!line.trim()) continue;

    const h1 = line.match(/^#\s+(.+)/);
    const h2 = line.match(/^##\s+(.+)/);

    if (h1 && !h2) {
      if (current) todos.push(current);
      current = { text: h1[1].trim(), subtodos: [] };
    } else if (h2 && current) {
      const subText = h2[1].trim();
      if (subText) current.subtodos.push(subText);
    }
  }

  if (current) todos.push(current);
  // Only keep groups that have at least one ## subtask; bare # headings with
  // only plain-text content underneath are documentation, not tasks.
  return todos.filter((t) => t.text && t.subtodos.length > 0);
}
