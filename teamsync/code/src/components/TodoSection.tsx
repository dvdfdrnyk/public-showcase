'use client';

import { useState, useRef, useEffect, useId, Fragment } from 'react';
import Collapse from './ui/Collapse';
import { createPortal } from 'react-dom';
import Confetti from './Confetti';
import { parseTodoMarkdown, type ParsedTodoGroup } from '@/lib/parseTodoMarkdown';
import type { TodoItem, SubTodoItem, ChildTodoItem } from '@/types/project';
import type { ClaimContext } from './MarkdownRenderer';
import ConfirmDialog from './ConfirmDialog';
import { BYTES, COUNT, TEXT, tooManyMessage } from '@/lib/limits';
import { bodyErrorText } from './error-text';
import { kilobytes } from './text-limits';
import { readableTextColor } from '@/lib/color';

/** The Tasks section's save failure. */
const TASKS_NOT_SAVED = 'Could not save. Try again.';

interface TodoSectionProps {
  projectId: string;
  initialTodos: TodoItem[];
  onDirtyChange?: (dirty: boolean) => void;
  onShowToast?: (message: string) => void;
  onTodosChange?: (todos: TodoItem[]) => void;
  claimContext?: ClaimContext;
}

// ─── Mini avatar — matches ProjectRow/TeamPage avatar pattern ─────────────────

function MiniAvatar({ account }: { account: { _id: string; name: string; tagColor?: string; avatarUrl?: string | null } }) {
  const borderColor = account.tagColor ?? '#A39C8F';
  if (account.avatarUrl) {
    return (
      <img
        src={account.avatarUrl}
        alt={account.name}
        title={account.name}
        className="w-6 h-6 rounded-full object-cover flex-shrink-0"
        style={{ border: `2px solid ${borderColor}` }}
      />
    );
  }
  const initial = account.name.charAt(0).toUpperCase();
  const fill = account.tagColor ?? '#A39C8F';
  return (
    <div
      className="w-6 h-6 rounded-full flex items-center justify-center text-[10px]/[14px] font-semibold flex-shrink-0"
      // Dark or light initial, whichever contrasts more with the fill (v2.0.10 row 2b).
      style={{ backgroundColor: fill, border: `2px solid ${borderColor}`, color: readableTextColor(fill) }}
      title={account.name}
    >
      {initial}
    </div>
  );
}

function makeId(): string {
  return crypto.randomUUID();
}

function now(): string {
  return new Date().toISOString();
}

// ─── Ownership-gate predicate (pure) ──────────────────────────────────────────
// Given the claim context and a task `_id`, return the account that BLOCKS a
// structural edit — i.e. a claimer who is not the current user — or null when the
// edit is allowed. A task is editable when it is unclaimed, or when the current
// user is among its claimers (top-level tasks allow multiple claimers). Exported
// for direct unit testing of the gate decision.
export function findBlockingClaimer(
  claimContext: ClaimContext | undefined,
  id: string,
): ClaimContext['accounts'][number] | null {
  if (!claimContext) return null;
  const ids = claimContext.claims.find((c) => c.heading === id)?.account_ids ?? [];
  if (ids.length === 0 || ids.includes(claimContext.currentUserId)) return null;
  const owner = claimContext.accounts.find((a) => a._id === ids[0]);
  return owner ?? { _id: ids[0], name: 'another user' };
}

// ─── Markdown import → todo tree (pure) ───────────────────────────────────────
// Maps parsed markdown groups to the todo model. A group lands as HEADING format
// (a TodoItem with a flat `subtodos[]`) unless the source genuinely nests a
// sub-heading with its own items — i.e. `### Sub` (+ `- items`) under a heading —
// in which case the sub-heading becomes a ChildTodoItem (STRUCTURED format). The
// parser only emits `children` for that genuine three-level case, and a child is
// treated as structured only when it carries its own subtasks; a childless
// sub-heading is flattened into the parent's `subtodos` so two-level markdown
// (`## Heading` + `- items`) never over-structures into ChildTodoItems.
// Exported for direct unit testing of the format mapping.
// Every imported text is clipped to TEXT.todoText, as the task fields' maxLength
// clips a paste (an imported value is set from code, so maxLength can't).
export function buildImportedTodos(parsed: ParsedTodoGroup[]): TodoItem[] {
  const makeSub = (text: string): SubTodoItem => ({
    _id: makeId(), text: clipTodoText(text), completed: false, completed_at: null, created_at: now(),
  });
  return parsed.map((group) => {
    const rawChildren = group.children ?? [];
    // Genuine Level-2 groups: a sub-heading with its own Level-3 subtasks.
    const structuredChildren = rawChildren.filter((c) => c.subtodos.length > 0);
    // Sub-headings with no items of their own are just flat tasks — fold them in.
    const flattenedChildTexts = rawChildren
      .filter((c) => c.subtodos.length === 0)
      .map((c) => c.text);
    return {
      _id: makeId(),
      text: clipTodoText(group.text),
      completed: false,
      completed_at: null,
      created_at: now(),
      subtodos: [...group.subtodos, ...flattenedChildTexts].map(makeSub),
      children: structuredChildren.map((child) => ({
        _id: makeId(),
        text: clipTodoText(child.text),
        subtodos: child.subtodos.map(makeSub),
      })),
    };
  });
}

/** The .md import's message when a file holds no tasks (or is too large to read). */
export const NO_TASKS_FOUND_MESSAGE = 'No tasks found. Use "- Task" lists or "# Heading" format.';
/** Approved by David (2026-12-21). The size is BYTES.todoImportFile's own ("256 KB"). */
export const TODO_IMPORT_TOO_LARGE = `Choose a .md file under ${kilobytes(BYTES.todoImportFile)}.`;

/** A task text cut to TEXT.todoText characters, never splitting a surrogate pair. */
export function clipTodoText(text: string): string {
  if (text.length <= TEXT.todoText) return text;
  let end = TEXT.todoText;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return text.slice(0, end).trimEnd();
}

function todoCounts(list: TodoItem[]): { top: number; nested: number; nodes: number } {
  let nested = 0;
  let nodes = list.length;
  for (const t of list) {
    const children = t.children ?? [];
    nested = Math.max(nested, t.subtodos.length, children.length);
    nodes += t.subtodos.length + children.length;
    for (const c of children) {
      nested = Math.max(nested, c.subtodos.length);
      nodes += c.subtodos.length;
    }
  }
  return { top: list.length, nested, nodes };
}

// The task list's count limits (the server refuses a Save past them): at most
// COUNT.todosTopLevel task headers, COUNT.todosNested items in any one list
// under them, COUNT.todoNodes items in all. A change is refused only when it
// grows a count that is past its limit, so a list stored before the limits
// existed can still be edited down. Null when the change fits.
// Exported for direct unit testing.
export function todoLimitMessage(prev: TodoItem[], next: TodoItem[]): string | null {
  const before = todoCounts(prev);
  const after = todoCounts(next);
  if (after.top > COUNT.todosTopLevel && after.top > before.top) {
    return tooManyMessage('A project', COUNT.todosTopLevel, 'task headers');
  }
  if (after.nested > COUNT.todosNested && after.nested > before.nested) {
    return tooManyMessage('A task', COUNT.todosNested, 'subtasks');
  }
  if (after.nodes > COUNT.todoNodes && after.nodes > before.nodes) {
    return tooManyMessage('A project', COUNT.todoNodes, 'tasks');
  }
  return null;
}

// ─── Progress state icons (color prop kept explicit for future animation) ────

function ProgressCheck({ color, animate }: { color: string; animate?: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true" className="flex-shrink-0">
      <path
        d="M2 6L4.5 8.5L10 3"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ strokeDasharray: 20 }}
        className={animate ? 'animate-draw-check' : ''}
      />
    </svg>
  );
}

function ProgressTilde({ color, animate }: { color: string; animate?: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true" className="flex-shrink-0">
      <path
        d="M1 6.5C2.5 4 4.5 9 6 6.5C7.5 4 9.5 9 11 6.5"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ strokeDasharray: 20 }}
        className={animate ? 'animate-draw-check' : ''}
      />
    </svg>
  );
}

function ProgressX({ color, animate }: { color: string; animate?: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true" className="flex-shrink-0">
      <path
        d="M3 3L9 9"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        style={{ strokeDasharray: 20 }}
        className={animate ? 'animate-draw-check' : ''}
      />
      <path
        d="M9 3L3 9"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        style={{ strokeDasharray: 20 }}
        className={animate ? 'animate-draw-check' : ''}
      />
    </svg>
  );
}

// ─── Animated progress icon — fades out current, then draws in next ──────────

type ProgressState = 'done' | 'partial' | 'none';

function ChildProgressIcon({ progressState }: { progressState: ProgressState }) {
  const [displayed, setDisplayed] = useState<ProgressState>(progressState);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (progressState === displayed) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- drives a timed fade-out/swap/fade-in animation when the progress value changes (cross-render sequencing); genuine effect
    setVisible(false);
    const t = setTimeout(() => {
      setDisplayed(progressState);
      setVisible(true);
    }, 220); // wait for 200ms fade-out to finish before drawing in
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progressState]);

  return (
    <div className={`flex-shrink-0 transition-opacity duration-200 ${visible ? 'opacity-100' : 'opacity-0'}`}>
      {displayed === 'done'    && <ProgressCheck color="#4ade80" animate />}
      {displayed === 'partial' && <ProgressTilde color="#f59e0b" animate />}
      {displayed === 'none'    && <ProgressX    color="#f87171" animate />}
    </div>
  );
}

// ─── SVG chevron — same path as MarkdownRenderer CollapsibleSection ──────────

function Chevron({ expanded }: { expanded: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`text-[#A39C8F] transition-transform duration-250 flex-shrink-0 ${expanded ? 'rotate-90' : ''}`}
      aria-hidden="true"
    >
      <path d="M4 2l4 4-4 4" />
    </svg>
  );
}

// ─── Action icon SVGs ─────────────────────────────────────────────────────────

function AddStepIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {/* vertical stroke down, then curve right */}
      <path d="M 2,1 L 2,7 Q 2,11.5 6,11.5 L 10.5,11.5" />
      {/* arrowhead pointing right */}
      <path d="M 9,9.5 L 10.5,11.5 L 9,13" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {/* lid */}
      <path d="M 1,3 L 11,3" />
      {/* handle */}
      <path d="M 4.5,3 L 4.5,2 Q 4.5,1 5.25,1 L 6.75,1 Q 7.5,1 7.5,2 L 7.5,3" />
      {/* body */}
      <path d="M 2,3 L 2.5,10.5 Q 2.5,11 3,11 L 9,11 Q 9.5,11 9.5,10.5 L 10,3" />
      {/* interior lines */}
      <path d="M 5,5 L 5.2,9 M 7,5 L 6.8,9" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8.5 1.5L10.5 3.5L4 10H2V8L8.5 1.5Z" />
      <path d="M7 3L9 5" />
    </svg>
  );
}

function ClaimPlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8" cy="8" r="6" strokeDasharray="3 2" />
      <path d="M 8,5 L 8,11 M 5,8 L 11,8" />
    </svg>
  );
}

// ─── Tooltip + icon button primitives ────────────────────────────────────────

function Tooltip({ label, children }: { label: string; children: React.ReactNode }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);

  return (
    <div
      ref={anchorRef}
      className="flex items-center justify-center"
      onMouseEnter={() => {
        const rect = anchorRef.current?.getBoundingClientRect();
        if (rect) setPos({ top: rect.top - 6, left: rect.left + rect.width / 2 });
      }}
      onMouseLeave={() => setPos(null)}
    >
      {children}
      {pos !== null && createPortal(
        <span
          style={{ position: 'fixed', top: pos.top, left: pos.left, transform: 'translateX(-50%) translateY(-100%)', zIndex: 9999 }}
          className="px-1.5 py-0.5 text-[10px]/[14px] text-[#EFECE7] bg-[#121212] border border-[#2E2E2E] whitespace-nowrap pointer-events-none"
        >
          {label}
        </span>,
        document.body,
      )}
    </div>
  );
}

function IconBtn({
  onClick,
  tooltip,
  danger = false,
  children,
}: {
  onClick: (e: React.MouseEvent) => void;
  tooltip: string;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip label={tooltip}>
      <button
        type="button"
        onClick={onClick}
        aria-label={tooltip}
        title={tooltip}
        className={`w-6 h-6 flex items-center justify-center transition-colors ${
          danger ? 'text-[#A39C8F] hover:text-red-400' : 'text-[#A39C8F] hover:text-[#EFECE7]'
        }`}
      >
        {children}
      </button>
    </Tooltip>
  );
}

// ─── Claim control: avatar stack + ○+ button ─────────────────────────────────
// claimedAccounts: all users who have claimed this item
// currentUserId: for determining unclaim vs display
// onClaim / onUnclaim / onClaimSingle: wired from claimContext
// singleUser: true for subtasks (only one claimer allowed)

function ClaimControl({
  claimedAccounts,
  currentUserId,
  onClaim,
  onUnclaim,
  onClaimSingle,
  singleUser = false,
  completed = false,
  plusClassName = '',
}: {
  claimedAccounts: Array<{ _id: string; name: string; tagColor?: string; avatarUrl?: string | null }>;
  currentUserId: string;
  onClaim: () => void;
  onUnclaim: () => void;
  onClaimSingle: () => void;
  singleUser?: boolean;
  completed?: boolean;
  plusClassName?: string;
}) {
  const showPlusButton = !completed && (!singleUser || claimedAccounts.length === 0);

  return (
    <div className="flex items-center gap-0.5 flex-shrink-0">
      {claimedAccounts.map((account) => (
        <Tooltip
          key={account._id}
          label={account._id === currentUserId ? 'Unclaim' : account.name}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (account._id === currentUserId) {
                onUnclaim();
              } else if (singleUser) {
                onClaimSingle();
              }
            }}
            className={`rounded-full transition-opacity ${account._id === currentUserId ? 'hover:opacity-70' : 'cursor-default'}`}
          >
            <MiniAvatar account={account} />
          </button>
        </Tooltip>
      ))}
      {showPlusButton && (
        <div className={plusClassName}>
          <Tooltip label={singleUser && claimedAccounts.length > 0 ? 'Take over' : 'Claim'}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (singleUser) onClaimSingle();
                else onClaim();
              }}
              className="w-6 h-6 flex items-center justify-center text-[#A39C8F] hover:text-[#EFECE7] transition-colors"
            >
              <ClaimPlusIcon />
            </button>
          </Tooltip>
        </div>
      )}
    </div>
  );
}

export default function TodoSection({ projectId, initialTodos, onDirtyChange, onShowToast, onTodosChange, claimContext }: TodoSectionProps) {
  const [todos, setTodos] = useState<TodoItem[]>(initialTodos);
  // Each expander's aria-controls names its body (row 9).
  const expanderIdBase = useId();
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [revertConfirmOpen, setRevertConfirmOpen] = useState(false);

  type EditingTarget =
    | { kind: 'todo'; id: string }
    | { kind: 'child'; id: string; todoId: string }
    | { kind: 'subtodo'; id: string; todoId: string; childId?: string };

  const [editingTarget, setEditingTarget] = useState<EditingTarget | null>(null);
  const [editText, setEditText] = useState('');

  const [newTaskText, setNewTaskText] = useState('');
  const [addingSubFor, setAddingSubFor] = useState<string | null>(null);
  const [addingSubForChild, setAddingSubForChild] = useState<{ todoId: string; childId: string } | null>(null);
  const [subText, setSubText] = useState('');
  const [newChildTexts, setNewChildTexts] = useState<Record<string, string>>({});
  const [newSubtaskTexts, setNewSubtaskTexts] = useState<Record<string, string>>({});
  const [pendingPromotion, setPendingPromotion] = useState<{ todoId: string; subId: string } | null>(null);

  // collapsedIds: items that are currently collapsed (empty = all expanded by default)
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => {
    const ids = new Set<string>();
    for (const todo of initialTodos) {
      if (todo.subtodos.length > 0 || (todo.children ?? []).length > 0) ids.add(todo._id);
      for (const child of todo.children ?? []) {
        if (child.subtodos.length > 0) ids.add(child._id);
      }
    }
    return ids;
  });

  const [confettiPos, setConfettiPos] = useState<{ x: number; y: number } | null>(null);
  const [confettiLarge, setConfettiLarge] = useState(false);

  // The import's message, and the too-many message when an add or an import
  // would take the list past its count limits (todoLimitMessage).
  const [importError, setImportError] = useState<string | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);

  // ─── Delete confirmation ───────────────────────────────────────────────────
  type PendingDelete =
    | { kind: 'todo'; todoId: string }
    | { kind: 'subtodo'; todoId: string; parentId: string; childId?: string }
    | { kind: 'child'; childId: string; todoId: string };

  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  function confirmDelete(pending: PendingDelete) {
    setPendingDelete(pending);
  }

  function executePendingDelete() {
    if (!pendingDelete) return;
    if (pendingDelete.kind === 'todo') {
      handleDelete(pendingDelete.todoId);
    } else if (pendingDelete.kind === 'subtodo') {
      handleDelete(pendingDelete.todoId, pendingDelete.parentId, pendingDelete.childId);
    } else {
      handleDeleteChild(pendingDelete.childId, pendingDelete.todoId);
    }
    setPendingDelete(null);
  }

  // ─── Derived counts ───────────────────────────────────────────────────────

  // A top-level todo with subtodos OR children is a non-checkable section header
  // (see `isContainer` in the render: the checkbox is only shown when !isContainer).
  // So it must NOT count as its own task — otherwise a fully-completed section can
  // never reach 100% (e.g. 3/3 done reads 3/4). Count only leaf tasks + subtodos.
  const totalCount = todos.reduce((acc, t) => {
    const isContainer = (t.children ?? []).length > 0 || t.subtodos.length > 0;
    return (
      acc +
      (isContainer ? 0 : 1) +
      t.subtodos.length +
      (t.children ?? []).reduce((a, c) => a + c.subtodos.length, 0)
    );
  }, 0);

  const completedCount = todos.reduce((acc, t) => {
    const isContainer = (t.children ?? []).length > 0 || t.subtodos.length > 0;
    return (
      acc +
      (!isContainer && t.completed ? 1 : 0) +
      t.subtodos.filter((s: SubTodoItem) => s.completed).length +
      (t.children ?? []).reduce((a, c) => a + c.subtodos.filter((s) => s.completed).length, 0)
    );
  }, 0);

  const hasCollapsible = todos.some(
    (t) => t.subtodos.length > 0 || (t.children ?? []).length > 0,
  );

  // ─── Collapse helpers ─────────────────────────────────────────────────────

  function isItemExpanded(id: string) {
    return !collapsedIds.has(id);
  }

  function toggleCollapse(id: string) {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function collapseAll() {
    const ids = new Set<string>();
    for (const todo of todos) {
      if (todo.subtodos.length > 0 || (todo.children ?? []).length > 0) {
        ids.add(todo._id);
      }
      for (const child of todo.children ?? []) {
        if (child.subtodos.length > 0) ids.add(child._id);
      }
    }
    setCollapsedIds(ids);
  }

  function ensureExpanded(id: string) {
    setCollapsedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  // ─── Local mutations ──────────────────────────────────────────────────────

  function mutateTodos(next: TodoItem[]) {
    setTodos(next);
    onTodosChange?.(next);
    setIsDirty(true);
    onDirtyChange?.(true);
  }

  /**
   * An add (or an import) that grows the list: applied only within the count
   * limits. Past them nothing changes, the too-many message shows, and the
   * caller keeps what was typed. Returns whether it was applied.
   */
  function addWithinLimits(next: TodoItem[]): boolean {
    const problem = todoLimitMessage(todos, next);
    if (problem) {
      setImportError(problem);
      return false;
    }
    setImportError(null);
    mutateTodos(next);
    return true;
  }

  // ─── Ownership gate for structural mutations ──────────────────────────────
  // Structural edits (adding/removing a step, promoting a task to a group, or a
  // deletion that demotes a group) rewrite the SHAPE of a task. If that task is
  // claimed exclusively by other users, block the edit so one person can't
  // restructure work someone else owns. A task that is unclaimed, or claimed by
  // the current user (even alongside others), stays freely editable. No claim
  // context → never blocks. Returns true when the caller should abort.
  function isBlockedByClaim(id: string, text: string): boolean {
    const blocker = findBlockingClaimer(claimContext, id);
    if (!blocker) return false;
    onShowToast?.(`"${text}" is claimed by ${blocker.name} — ask them to make this change`);
    return true;
  }

  function handleAddTask(e: React.FormEvent) {
    e.preventDefault();
    const text = newTaskText.trim();
    if (!text) return;
    if (!addWithinLimits([
      ...todos,
      { _id: makeId(), text, completed: false, completed_at: null, created_at: now(), subtodos: [], children: [] },
    ])) return;
    setNewTaskText('');
  }

  function openAddSub(todoId: string) {
    setAddingSubFor(todoId);
    setAddingSubForChild(null);
    setSubText('');
    ensureExpanded(todoId);
  }

  function openAddSubForChild(todoId: string, childId: string) {
    setAddingSubForChild({ todoId, childId });
    setAddingSubFor(null);
    setSubText('');
    ensureExpanded(childId);
  }

  function handleAddSub(parentId: string) {
    const parent = todos.find((t) => t._id === parentId);
    if (isBlockedByClaim(parentId, parent?.text ?? 'This task')) return;
    const text = subText.trim();
    if (!text) return;
    const newSub: SubTodoItem = { _id: makeId(), text, completed: false, completed_at: null, created_at: now() };
    if (!addWithinLimits(todos.map((t) => t._id === parentId ? { ...t, subtodos: [...t.subtodos, newSub] } : t))) return;
    setSubText('');
    setAddingSubFor(null);
  }

  function handleAddSubToChild(todoId: string, childId: string) {
    const child = todos.find((t) => t._id === todoId)?.children?.find((c) => c._id === childId);
    if (isBlockedByClaim(childId, child?.text ?? 'This task')) return;
    const text = subText.trim();
    if (!text) return;
    const newSub: SubTodoItem = { _id: makeId(), text, completed: false, completed_at: null, created_at: now() };
    if (!addWithinLimits(
      todos.map((t) =>
        t._id === todoId
          ? { ...t, children: (t.children ?? []).map((c) => c._id === childId ? { ...c, subtodos: [...c.subtodos, newSub] } : c) }
          : t,
      ),
    )) return;
    setSubText('');
    setAddingSubForChild(null);
  }

  function handleAddSubtaskToChild(todoId: string, childId: string) {
    const child = todos.find((t) => t._id === todoId)?.children?.find((c) => c._id === childId);
    if (isBlockedByClaim(childId, child?.text ?? 'This task')) return;
    const text = (newSubtaskTexts[childId] ?? '').trim();
    if (!text) return;
    const newSub: SubTodoItem = { _id: makeId(), text, completed: false, completed_at: null, created_at: now() };
    if (!addWithinLimits(
      todos.map((t) =>
        t._id === todoId
          ? { ...t, children: (t.children ?? []).map((c) => c._id === childId ? { ...c, subtodos: [...c.subtodos, newSub] } : c) }
          : t,
      ),
    )) return;
    setNewSubtaskTexts((prev) => ({ ...prev, [childId]: '' }));
    ensureExpanded(childId);
  }

  function handleDelete(todoId: string, parentId?: string, childId?: string) {
    if (childId && parentId) {
      // Deleting a subtask can DEMOTE its child group back to a flat task — a
      // structural change to that (possibly claimed) group. Gate on the group.
      const child = todos.find((t) => t._id === parentId)?.children?.find((c) => c._id === childId);
      if (isBlockedByClaim(childId, child?.text ?? 'This task')) return;
      mutateTodos(
        todos.map((t) => {
          if (t._id !== parentId) return t;
          const updatedChildren = (t.children ?? []).map((c) =>
            c._id === childId ? { ...c, subtodos: c.subtodos.filter((s) => s._id !== todoId) } : c,
          );
          // Demote any child group that now has no subtasks back to a flat subtask
          const toKeep = updatedChildren.filter((c) => c.subtodos.length > 0);
          const toDemote = updatedChildren
            .filter((c) => c.subtodos.length === 0)
            .map((c): SubTodoItem => ({ _id: c._id, text: c.text, completed: false, completed_at: null, created_at: now() }));
          return { ...t, children: toKeep, subtodos: [...t.subtodos, ...toDemote] };
        }),
      );
    } else if (parentId) {
      const sub = todos.find((t) => t._id === parentId)?.subtodos.find((s) => s._id === todoId);
      if (isBlockedByClaim(todoId, sub?.text ?? 'This task')) return;
      mutateTodos(todos.map((t) => t._id === parentId ? { ...t, subtodos: t.subtodos.filter((s) => s._id !== todoId) } : t));
    } else {
      const todo = todos.find((t) => t._id === todoId);
      if (isBlockedByClaim(todoId, todo?.text ?? 'This task')) return;
      mutateTodos(todos.filter((t) => t._id !== todoId));
    }
  }

  function handlePromoteSubToChild(todoId: string, subId: string) {
    const sub = todos.find((t) => t._id === todoId)?.subtodos.find((s) => s._id === subId);
    if (isBlockedByClaim(subId, sub?.text ?? 'This task')) return;
    // Don't restructure yet — just mark as pending so the user can add the first step.
    // Structured format only applies once a child subtask is actually committed.
    setPendingPromotion({ todoId, subId });
    setAddingSubFor(null);
    setSubText('');
    ensureExpanded(todoId);
  }

  function handleCommitPromotion() {
    if (!pendingPromotion) return;
    const text = subText.trim();
    if (!text) return;
    const { todoId, subId } = pendingPromotion;
    const parentTodo = todos.find((t) => t._id === todoId);
    if (!parentTodo) return;
    const sub = parentTodo.subtodos.find((s) => s._id === subId);
    if (!sub) return;
    if (isBlockedByClaim(subId, sub.text)) return;
    const firstStep: SubTodoItem = { _id: makeId(), text, completed: false, completed_at: null, created_at: now() };
    const newChild: ChildTodoItem = { _id: sub._id, text: sub.text, subtodos: [firstStep] };
    if (!addWithinLimits(todos.map((t) =>
      t._id === todoId
        ? { ...t, subtodos: t.subtodos.filter((s) => s._id !== subId), children: [...(t.children ?? []), newChild] }
        : t,
    ))) return;
    setPendingPromotion(null);
    setSubText('');
    ensureExpanded(subId);
  }

  function handleAddChild(todoId: string) {
    const text = (newChildTexts[todoId] ?? '').trim();
    if (!text) return;
    const target = todos.find((t) => t._id === todoId);
    if (!target) return;
    if (isBlockedByClaim(todoId, target.text)) return;
    // If the todo already has child sections (structured format), add another section.
    // Otherwise it's still heading format — add a flat subtask to keep it consistent.
    let next: TodoItem[];
    if ((target.children ?? []).length > 0) {
      const newChild: ChildTodoItem = { _id: makeId(), text, subtodos: [] };
      next = todos.map((t) => t._id === todoId ? { ...t, children: [...(t.children ?? []), newChild] } : t);
    } else {
      const newSub: SubTodoItem = { _id: makeId(), text, completed: false, completed_at: null, created_at: now() };
      next = todos.map((t) => t._id === todoId ? { ...t, subtodos: [...t.subtodos, newSub] } : t);
    }
    if (!addWithinLimits(next)) return;
    setNewChildTexts((prev) => ({ ...prev, [todoId]: '' }));
    ensureExpanded(todoId);
  }

  function handleDeleteChild(childId: string, todoId: string) {
    const child = todos.find((t) => t._id === todoId)?.children?.find((c) => c._id === childId);
    if (isBlockedByClaim(childId, child?.text ?? 'This task')) return;
    mutateTodos(todos.map((t) => t._id === todoId ? { ...t, children: (t.children ?? []).filter((c) => c._id !== childId) } : t));
  }

  function handleComplete(
    todoId: string,
    e: React.MouseEvent<HTMLButtonElement>,
    parentId?: string,
    childId?: string,
  ) {
    const rect = e.currentTarget.getBoundingClientRect();
    const pos = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };

    // Detect if this completion finishes an entire child section
    let sectionComplete = false;
    if (childId && parentId) {
      const parentTodo = todos.find((t) => t._id === parentId);
      const childGroup = parentTodo?.children?.find((c) => c._id === childId);
      if (childGroup && childGroup.subtodos.length > 0) {
        const remainingAfter = childGroup.subtodos.filter((s) => s._id !== todoId && !s.completed).length;
        if (remainingAfter === 0) sectionComplete = true;
      }
    }

    setConfettiPos(pos);
    setConfettiLarge(sectionComplete);

    if (childId && parentId) {
      mutateTodos(
        todos.map((t) =>
          t._id === parentId
            ? { ...t, children: (t.children ?? []).map((c) => c._id === childId ? { ...c, subtodos: c.subtodos.map((s) => s._id === todoId ? { ...s, completed: true, completed_at: now() } : s) } : c) }
            : t,
        ),
      );
    } else if (parentId) {
      mutateTodos(todos.map((t) => t._id === parentId ? { ...t, subtodos: t.subtodos.map((s) => s._id === todoId ? { ...s, completed: true, completed_at: now() } : s) } : t));
    } else {
      mutateTodos(todos.map((t) => t._id === todoId ? { ...t, completed: true, completed_at: now() } : t));
    }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    // A file past BYTES.todoImportFile is not read.
    if (file.size > BYTES.todoImportFile) {
      setImportError(TODO_IMPORT_TOO_LARGE);
      return;
    }
    const text = await file.text();
    const parsed = parseTodoMarkdown(text);
    if (parsed.length === 0) {
      setImportError(NO_TASKS_FOUND_MESSAGE);
      return;
    }
    addWithinLimits([...todos, ...buildImportedTodos(parsed)]);
  }

  // ─── Revert ───────────────────────────────────────────────────────────────

  function handleRevert() {
    setTodos(initialTodos);
    onTodosChange?.(initialTodos);
    setIsDirty(false);
    onDirtyChange?.(false);
    setSaveError(null);
    setRevertConfirmOpen(false);
    onShowToast?.('Changes reverted');
  }

  // ─── Save ─────────────────────────────────────────────────────────────────

  async function handleSave() {
    setIsSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/todos`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ todos }),
      });
      const data = await res.json();
      if (res.ok) {
        setTodos(data.todos);
        onTodosChange?.(data.todos);
        setIsDirty(false);
        onDirtyChange?.(false);
        onShowToast?.('Task progress saved');
      } else {
        // A plain sentence from the server (a limit template) or the screen's
        // own fallback; never a code or `Error 400` (David, 2026-12-20).
        setSaveError(bodyErrorText(data, res.status, TASKS_NOT_SAVED, 'tasks save'));
      }
    } catch {
      setSaveError(TASKS_NOT_SAVED);
    } finally {
      setIsSaving(false);
    }
  }

  // ─── Shared checkbox renderer ─────────────────────────────────────────────

  function CheckboxDone({ size = 'md', onClick }: { size?: 'md' | 'sm'; onClick?: () => void }) {
    const dim = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${dim} flex-shrink-0 flex items-center justify-center border border-[#EFECE7]/20 hover:border-[#EFECE7]/40 transition-colors`}
        aria-label="Mark as incomplete"
      >
        <svg width="10" height="8" viewBox="0 0 10 8" fill="none" aria-hidden="true">
          <path d="M1 4L3.5 6.5L9 1" stroke="#A39C8F" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    );
  }

  function handleUncomplete(todoId: string, parentId?: string, childId?: string) {
    if (childId && parentId) {
      mutateTodos(
        todos.map((t) =>
          t._id === parentId
            ? { ...t, children: (t.children ?? []).map((c) => c._id === childId ? { ...c, subtodos: c.subtodos.map((s) => s._id === todoId ? { ...s, completed: false, completed_at: null } : s) } : c) }
            : t,
        ),
      );
    } else if (parentId) {
      mutateTodos(todos.map((t) => t._id === parentId ? { ...t, subtodos: t.subtodos.map((s) => s._id === todoId ? { ...s, completed: false, completed_at: null } : s) } : t));
    } else {
      mutateTodos(todos.map((t) => t._id === todoId ? { ...t, completed: false, completed_at: null } : t));
    }
  }

  // ─── Inline edit ──────────────────────────────────────────────────────────

  function startEdit(target: EditingTarget, currentText: string) {
    setEditingTarget(target);
    setEditText(currentText);
  }

  function cancelEdit() {
    setEditingTarget(null);
    setEditText('');
  }

  function commitEdit() {
    if (!editingTarget) return;
    const text = editText.trim();
    if (!text) { cancelEdit(); return; }
    if (editingTarget.kind === 'todo') {
      mutateTodos(todos.map((t) => t._id === editingTarget.id ? { ...t, text } : t));
    } else if (editingTarget.kind === 'child') {
      mutateTodos(todos.map((t) =>
        t._id === editingTarget.todoId
          ? { ...t, children: (t.children ?? []).map((c) => c._id === editingTarget.id ? { ...c, text } : c) }
          : t,
      ));
    } else {
      if (editingTarget.childId) {
        mutateTodos(todos.map((t) =>
          t._id === editingTarget.todoId
            ? { ...t, children: (t.children ?? []).map((c) => c._id === editingTarget.childId ? { ...c, subtodos: c.subtodos.map((s) => s._id === editingTarget.id ? { ...s, text } : s) } : c) }
            : t,
        ));
      } else {
        mutateTodos(todos.map((t) =>
          t._id === editingTarget.todoId
            ? { ...t, subtodos: t.subtodos.map((s) => s._id === editingTarget.id ? { ...s, text } : s) }
            : t,
        ));
      }
    }
    setEditingTarget(null);
    setEditText('');
  }

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    // data-skel: the keys the project page's skeleton pairs with (v2.0.10 row 10).
    <div className="mb-6" data-skel="tasks">
      {/* Section header */}
      <div className="mb-3">
        {/* Row 1: heading + progress + save status */}
        <div className="flex items-center gap-2.5 mb-2">
          <h2 className="text-xs uppercase tracking-widest text-[#A39C8F]">Tasks</h2>
          {totalCount > 0 && (
            <span className="text-xs text-[#A39C8F]/60">{completedCount}/{totalCount}</span>
          )}
          {totalCount > 0 && (
            <div className="h-1 w-16 bg-[#2E2E2E] overflow-hidden">
              <div
                className="h-full bg-[#A39C8F]/50 transition-all duration-500"
                style={{ width: `${(completedCount / totalCount) * 100}%` }}
              />
            </div>
          )}
          {isDirty && (
            <span className="text-[10px]/[14px] text-[#A39C8F]/50 uppercase tracking-widest">unsaved</span>
          )}
          {saveError && <span className="text-xs text-red-400">{saveError}</span>}
          {importError && <span className="text-xs text-red-400">{importError}</span>}
        </div>

        {/* Row 2: left = save actions, right = view actions */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {isDirty && (
              <>
                <button
                  type="button"
                  onClick={() => setRevertConfirmOpen(true)}
                  disabled={isSaving}
                  className="text-xs uppercase tracking-widest btn-trim btn-pad-1.5 border border-[#2E2E2E] text-[#A39C8F] hover:border-red-500 hover:text-red-400 transition-colors disabled:opacity-50"
                >
                  Revert Changes
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaving}
                  className="text-xs uppercase tracking-widest btn-trim btn-pad-1.5 border border-green-600 text-white bg-green-600 hover:bg-green-700 hover:border-green-700 transition-colors disabled:opacity-50"
                >
                  {isSaving ? 'Saving…' : 'Save Progress'}
                </button>
              </>
            )}
          </div>
          <div className="flex items-center gap-3">
            {hasCollapsible && (
              <button
                type="button"
                onClick={collapseAll}
                className="text-[#A39C8F] border border-[#2E2E2E] hover:border-[#EFECE7] hover:text-[#EFECE7] text-xs uppercase tracking-widest btn-trim btn-pad-1.5 transition-colors"
              >
                Collapse All
              </button>
            )}
            <button
              type="button"
              onClick={() => { setImportError(null); importFileRef.current?.click(); }}
              className="text-xs text-[#A39C8F] hover:text-[#EFECE7] uppercase tracking-widest transition-colors"
            >
              ↑ Import .md
            </button>
            <input ref={importFileRef} type="file" accept=".md,text/markdown" onChange={handleImportFile} className="hidden" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* Task cards — same bordered card pattern as MarkdownRenderer CollapsibleSection */}
      <div>
        {todos.length === 0 && (
          <div className="border border-[#2E2E2E] bg-[#232323] px-4 py-8 text-center text-xs text-[#A39C8F]/60">
            No tasks yet — add one below or import from a .md file.
          </div>
        )}

        {todos.map((todo, todoIndex) => {
          const hasChildren = (todo.children ?? []).length > 0;
          const isCollapsible = hasChildren || todo.subtodos.length > 0;
          const isContainer = isCollapsible; // todos with subtodos or children act as group headers
          const expanded = isItemExpanded(todo._id);

          const todoClaimedIds = claimContext?.claims.find((c) => c.heading === todo._id)?.account_ids ?? [];
          const todoClaimedAccounts = todoClaimedIds
            .map((id) => claimContext?.accounts.find((a) => a._id === id))
            .filter(Boolean) as NonNullable<ClaimContext['accounts'][number]>[];
          const subtaskClaimUnlocked = claimContext ? todoClaimedIds.includes(claimContext.currentUserId) : false;

          return (
            <div key={todo._id} className="border border-[#2E2E2E] bg-[#232323] mb-2 hover:border-[#383838] transition-colors" data-skel={`task-${todoIndex}`}>
              {/* Top-level header row */}
              <div className="px-3 py-4 flex items-center gap-2.5 group">

                {/* LEFT: chevron (only when collapsible) — plain spacer otherwise for alignment */}
                {isCollapsible ? (
                  <button
                    type="button"
                    onClick={() => toggleCollapse(todo._id)}
                    className="w-4 flex-shrink-0 flex items-center justify-center text-[#A39C8F] hover:text-[#EFECE7] cursor-pointer transition-colors"
                    aria-label={expanded ? 'Collapse' : 'Expand'}
                    aria-expanded={expanded}
                    aria-controls={`${expanderIdBase}-${todo._id}`}
                  >
                    <Chevron expanded={expanded} />
                  </button>
                ) : (
                  <div className="w-4 flex-shrink-0" />
                )}

                {/* Checkbox (leaf todos only) */}
                {!isContainer && (
                  todo.completed ? (
                    <CheckboxDone onClick={() => handleUncomplete(todo._id)} />
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); handleComplete(todo._id, e); }}
                      className="w-5 h-5 flex-shrink-0 border border-[#EFECE7]/40 hover:border-[#EFECE7] transition-colors"
                      aria-label={`Mark "${todo.text}" as complete`}
                    />
                  )
                )}

                {/* Title */}
                {editingTarget?.kind === 'todo' && editingTarget.id === todo._id ? (
                  <input
                    autoFocus
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    maxLength={TEXT.todoText}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitEdit(); } if (e.key === 'Escape') cancelEdit(); }}
                    onBlur={commitEdit}
                    className={`flex-1 text-sm min-w-0 bg-transparent outline-none border-b border-[#A39C8F]/40 ${
                      isContainer ? 'text-[#A39C8F] uppercase tracking-wide text-xs'
                      : todo.completed ? 'line-through text-[#A39C8F]'
                      : 'text-[#EFECE7]'
                    }`}
                  />
                ) : (
                  <span
                    className={`flex-1 text-sm min-w-0 break-words ${
                      isContainer ? 'text-[#A39C8F] uppercase tracking-wide text-xs'
                      : todo.completed ? 'line-through text-[#A39C8F]'
                      : 'text-[#EFECE7]'
                    }`}
                    onClick={isContainer ? () => toggleCollapse(todo._id) : undefined}
                    style={isContainer ? { cursor: 'pointer' } : undefined}
                  >
                    {todo.text}
                  </span>
                )}

                {/* RIGHT: avatars always visible; claim + other actions fade in on hover */}
                <div className="flex items-center gap-0.5 flex-shrink-0">
                  {claimContext && !todo.completed && (
                    <ClaimControl
                      claimedAccounts={todoClaimedAccounts}
                      currentUserId={claimContext.currentUserId}
                      onClaim={() => { claimContext.onClaim(todo._id); onShowToast?.(`Claimed "${todo.text}"`); }}
                      onUnclaim={() => { claimContext.onUnclaim(todo._id); onShowToast?.(`Unclaimed "${todo.text}"`); }}
                      onClaimSingle={() => { claimContext.onClaimSingle(todo._id); onShowToast?.(`Claimed "${todo.text}"`); }}
                      plusClassName="opacity-0 group-hover:opacity-100 transition-opacity"
                    />
                  )}
                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                    {!hasChildren && !todo.completed && (
                      <IconBtn tooltip="Add step" onClick={(e) => { e.stopPropagation(); openAddSub(todo._id); }}>
                        <AddStepIcon />
                      </IconBtn>
                    )}
                    {editingTarget?.id !== todo._id && (
                      <IconBtn tooltip="Rename" onClick={(e) => { e.stopPropagation(); startEdit({ kind: 'todo', id: todo._id }, todo.text); }}>
                        <PencilIcon />
                      </IconBtn>
                    )}
                    <IconBtn tooltip="Delete" danger onClick={(e) => { e.stopPropagation(); confirmDelete({ kind: 'todo', todoId: todo._id }); }}>
                      <TrashIcon />
                    </IconBtn>
                  </div>
                </div>
              </div>

              {/* Collapsible content — B3, row 9: height then fade, 200 ms (inert while closed) */}
              {(isCollapsible || addingSubFor === todo._id) && (
                <Collapse open={expanded} id={`${expanderIdBase}-${todo._id}`}>
                    <div className="border-t border-[#2E2E2E]">
                      {/* Children section (structured groups) — shown when any children exist */}
                      {(todo.children ?? []).length > 0 && (
                        /* Container todo: render child groups */
                        <div>
                          {(todo.children ?? []).map((child: ChildTodoItem) => {
                            const childCollapsible = child.subtodos.length > 0;
                            const childExpanded = isItemExpanded(child._id);
                            const childTotal = child.subtodos.length;
                            const childCompleted = child.subtodos.filter((s) => s.completed).length;

                            const childClaimedIds = claimContext?.claims.find((c) => c.heading === child._id)?.account_ids ?? [];
                            const childClaimedAccounts = childClaimedIds
                              .map((id) => claimContext?.accounts.find((a) => a._id === id))
                              .filter(Boolean) as NonNullable<ClaimContext['accounts'][number]>[];
                            const childSubtaskClaimUnlocked = claimContext ? childClaimedIds.includes(claimContext.currentUserId) : false;

                            return (
                              <div key={child._id} className="border-b border-[#2E2E2E] last:border-b-0">
                                {/* Child group header */}
                                <div className="pl-7 pr-3 py-3.5 flex items-center gap-2.5 bg-[#1E1E1E] group/child">

                                  {/* LEFT: chevron */}
                                  <button
                                    type="button"
                                    onClick={() => childCollapsible && toggleCollapse(child._id)}
                                    className={`w-4 flex-shrink-0 flex items-center justify-center transition-colors ${
                                      childCollapsible ? 'text-[#A39C8F] hover:text-[#EFECE7] cursor-pointer' : 'text-transparent cursor-default pointer-events-none'
                                    }`}
                                    aria-label={childExpanded ? 'Collapse' : 'Expand'}
                                    aria-expanded={childCollapsible ? childExpanded : undefined}
                                    aria-controls={childCollapsible ? `${expanderIdBase}-${child._id}` : undefined}
                                    tabIndex={childCollapsible ? 0 : -1}
                                  >
                                    <Chevron expanded={childExpanded} />
                                  </button>

                                  <ChildProgressIcon
                                    progressState={childTotal > 0 && childCompleted === childTotal ? 'done' : childCompleted > 0 ? 'partial' : 'none'}
                                  />
                                  {editingTarget?.kind === 'child' && editingTarget.id === child._id ? (
                                    <input
                                      autoFocus
                                      value={editText}
                                      onChange={(e) => setEditText(e.target.value)}
                                      maxLength={TEXT.todoText}
                                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitEdit(); } if (e.key === 'Escape') cancelEdit(); }}
                                      onBlur={commitEdit}
                                      className="flex-1 text-sm text-[#EFECE7] min-w-0 bg-transparent outline-none border-b border-[#A39C8F]/40"
                                    />
                                  ) : (
                                    <span
                                      className="flex-1 text-sm text-[#EFECE7] min-w-0 break-words"
                                      onClick={childCollapsible ? () => toggleCollapse(child._id) : undefined}
                                      style={childCollapsible ? { cursor: 'pointer' } : undefined}
                                    >
                                      {child.text}
                                    </span>
                                  )}

                                  {/* Avatars always visible; claim + other actions fade in on hover */}
                                  <div className="flex items-center gap-0.5 flex-shrink-0">
                                    {claimContext && (
                                      <ClaimControl
                                        claimedAccounts={childClaimedAccounts}
                                        currentUserId={claimContext.currentUserId}
                                        onClaim={() => { claimContext.onClaim(child._id); onShowToast?.(`Claimed "${child.text}"`); }}
                                        onUnclaim={() => { claimContext.onUnclaim(child._id); onShowToast?.(`Unclaimed "${child.text}"`); }}
                                        onClaimSingle={() => { claimContext.onClaimSingle(child._id); onShowToast?.(`Claimed "${child.text}"`); }}
                                        plusClassName="opacity-0 group-hover/child:opacity-100 transition-opacity"
                                      />
                                    )}
                                    <div className="flex items-center gap-0.5 opacity-0 group-hover/child:opacity-100 transition-opacity">
                                      <IconBtn tooltip="Add step" onClick={(e) => { e.stopPropagation(); openAddSubForChild(todo._id, child._id); }}>
                                        <AddStepIcon />
                                      </IconBtn>
                                      {editingTarget?.id !== child._id && (
                                        <IconBtn tooltip="Rename" onClick={(e) => { e.stopPropagation(); startEdit({ kind: 'child', id: child._id, todoId: todo._id }, child.text); }}>
                                          <PencilIcon />
                                        </IconBtn>
                                      )}
                                      <IconBtn tooltip="Delete" danger onClick={(e) => { e.stopPropagation(); confirmDelete({ kind: 'child', childId: child._id, todoId: todo._id }); }}>
                                        <TrashIcon />
                                      </IconBtn>
                                    </div>
                                  </div>
                                </div>

                                {/* Child subtodos — B3, row 9: height then fade, 200 ms; always rendered (inert while closed) */}
                                <Collapse open={childExpanded} id={`${expanderIdBase}-${child._id}`}>
                                    <div>
                                      {child.subtodos.map((sub) => {
                                          const subClaimerId = claimContext?.claims.find((c) => c.heading === sub._id)?.account_ids[0];
                                          const subClaimer = subClaimerId ? claimContext?.accounts.find((a) => a._id === subClaimerId) : null;
                                          const subBgColor = subClaimer?.tagColor ? `${subClaimer.tagColor}18` : undefined;
                                          const subClaimedAccounts = subClaimer ? [subClaimer] : [];
                                          return (
                                            <div
                                              key={sub._id}
                                              className={`flex items-center gap-2.5 pl-16 pr-3 py-3 border-t border-[#1C1C1C] group/sub ${sub.completed ? 'opacity-50' : ''}`}
                                              style={{ backgroundColor: subBgColor ?? 'transparent', transition: 'background-color 400ms ease' }}
                                            >
                                              {sub.completed ? (
                                                <CheckboxDone size="sm" onClick={() => handleUncomplete(sub._id, todo._id, child._id)} />
                                              ) : (
                                                <button
                                                  type="button"
                                                  onClick={(e) => handleComplete(sub._id, e, todo._id, child._id)}
                                                  className="w-4 h-4 flex-shrink-0 border border-[#EFECE7]/40 hover:border-[#EFECE7] transition-colors"
                                                  aria-label={`Mark "${sub.text}" as complete`}
                                                />
                                              )}
                                              {editingTarget?.kind === 'subtodo' && editingTarget.id === sub._id ? (
                                                <input
                                                  autoFocus
                                                  value={editText}
                                                  onChange={(e) => setEditText(e.target.value)}
                                                  maxLength={TEXT.todoText}
                                                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitEdit(); } if (e.key === 'Escape') cancelEdit(); }}
                                                  onBlur={commitEdit}
                                                  className={`flex-1 text-sm min-w-0 bg-transparent outline-none border-b border-[#A39C8F]/40 ${sub.completed ? 'line-through text-[#A39C8F]' : 'text-[#EFECE7]'}`}
                                                />
                                              ) : (
                                                <span className={`flex-1 text-sm min-w-0 break-words ${sub.completed ? 'line-through text-[#A39C8F]' : 'text-[#EFECE7]'}`}>
                                                  {sub.text}
                                                </span>
                                              )}
                                              <div className="flex items-center gap-0.5 flex-shrink-0">
                                                {claimContext && childSubtaskClaimUnlocked && !sub.completed && (
                                                  <ClaimControl
                                                    claimedAccounts={subClaimedAccounts}
                                                    currentUserId={claimContext.currentUserId}
                                                    onClaim={() => { claimContext.onClaimSingle(sub._id); onShowToast?.(`Claimed "${sub.text}"`); }}
                                                    onUnclaim={() => { claimContext.onUnclaim(sub._id); onShowToast?.(`Unclaimed "${sub.text}"`); }}
                                                    onClaimSingle={() => { claimContext.onClaimSingle(sub._id); onShowToast?.(`Claimed "${sub.text}"`); }}
                                                    singleUser
                                                    plusClassName="opacity-0 group-hover/sub:opacity-100 transition-opacity"
                                                  />
                                                )}
                                                <div className="flex items-center gap-0.5 opacity-0 group-hover/sub:opacity-100 transition-opacity">
                                                  {editingTarget?.id !== sub._id && (
                                                    <IconBtn tooltip="Rename" onClick={(e) => { e.stopPropagation(); startEdit({ kind: 'subtodo', id: sub._id, todoId: todo._id, childId: child._id }, sub.text); }}>
                                                      <PencilIcon />
                                                    </IconBtn>
                                                  )}
                                                  <IconBtn tooltip="Delete" danger onClick={() => confirmDelete({ kind: 'subtodo', todoId: sub._id, parentId: todo._id, childId: child._id })}>
                                                    <TrashIcon />
                                                  </IconBtn>
                                                </div>
                                              </div>
                                            </div>
                                          );
                                        })}
                                        {addingSubForChild?.todoId === todo._id && addingSubForChild?.childId === child._id && (
                                          <div className="flex items-center gap-2.5 pl-16 pr-3 py-3 border-t border-[#1C1C1C] bg-[#1A1A1A]">
                                            <div className="w-4 h-4 flex-shrink-0 border border-dashed border-[#383838]" />
                                            <input
                                              autoFocus
                                              value={subText}
                                              onChange={(e) => setSubText(e.target.value)}
                                              maxLength={TEXT.todoText}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter') handleAddSubToChild(todo._id, child._id);
                                                if (e.key === 'Escape') { setAddingSubForChild(null); setSubText(''); }
                                              }}
                                              placeholder="Add new Subtask…"
                                              className="flex-1 bg-transparent text-sm text-[#EFECE7] placeholder-[#383838] outline-none"
                                            />
                                            {subText.trim() && (
                                              <button type="button" onClick={() => handleAddSubToChild(todo._id, child._id)} className="text-[11px]/[16px] text-[#A39C8F] hover:text-[#EFECE7] uppercase tracking-widest transition-colors">Add</button>
                                            )}
                                            <button type="button" onClick={() => { setAddingSubForChild(null); setSubText(''); }} className="text-sm leading-none text-[#A39C8F] hover:text-[#EFECE7] transition-colors">×</button>
                                          </div>
                                        )}
                                        {/* Persistent "Add new Subtask" input — always at bottom of child group */}
                                        <form
                                          onSubmit={(e) => { e.preventDefault(); handleAddSubtaskToChild(todo._id, child._id); }}
                                          className="flex items-center gap-2.5 pl-16 pr-3 py-3 border-t border-[#1C1C1C]"
                                        >
                                          <div className="w-4 h-4 flex-shrink-0 border border-dashed border-[#2E2E2E]" />
                                          <input
                                            value={newSubtaskTexts[child._id] ?? ''}
                                            onChange={(e) => setNewSubtaskTexts((prev) => ({ ...prev, [child._id]: e.target.value }))}
                                            maxLength={TEXT.todoText}
                                            onKeyDown={(e) => { if (e.key === 'Escape') setNewSubtaskTexts((prev) => ({ ...prev, [child._id]: '' })); }}
                                            placeholder="Add new Subtask…"
                                            className="flex-1 bg-transparent text-sm text-[#EFECE7] placeholder-[#2E2E2E] outline-none"
                                          />
                                          {(newSubtaskTexts[child._id] ?? '').trim() && (
                                            <button type="submit" className="text-[11px]/[16px] text-[#A39C8F] hover:text-[#EFECE7] uppercase tracking-widest transition-colors flex-shrink-0">Add</button>
                                          )}
                                        </form>
                                      </div>
                                </Collapse>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {/* Subtodos section (flat items) — shown when subtodos exist or input is open */}
                      {(todo.subtodos.length > 0 || addingSubFor === todo._id) && (
                        /* Flat subtodos */
                        <div>
                          {todo.subtodos.map((sub: SubTodoItem) => {
                            const subClaimerId = claimContext?.claims.find((c) => c.heading === sub._id)?.account_ids[0];
                            const subClaimer = subClaimerId ? claimContext?.accounts.find((a) => a._id === subClaimerId) : null;
                            const subBgColor = subClaimer?.tagColor ? `${subClaimer.tagColor}18` : undefined;
                            const subClaimedAccounts = subClaimer ? [subClaimer] : [];
                            const isPendingTarget = pendingPromotion?.subId === sub._id && pendingPromotion?.todoId === todo._id;
                            return (
                              <Fragment key={sub._id}>
                              <div
                                className={`flex items-center gap-2.5 px-3 py-3 border-b border-[#1C1C1C] ${isPendingTarget ? '' : 'last:border-b-0'} group/sub ${sub.completed ? 'opacity-50' : ''}`}
                                style={{ backgroundColor: subBgColor ?? 'transparent', transition: 'background-color 400ms ease' }}
                              >
                                {/* indent spacer aligns with parent checkbox */}
                                <div className="w-4 flex-shrink-0" />
                                {sub.completed ? (
                                  <CheckboxDone size="sm" onClick={() => handleUncomplete(sub._id, todo._id)} />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => handleComplete(sub._id, e, todo._id)}
                                    className="w-4 h-4 flex-shrink-0 border border-[#EFECE7]/40 hover:border-[#EFECE7] transition-colors"
                                    aria-label={`Mark "${sub.text}" as complete`}
                                  />
                                )}
                                {editingTarget?.kind === 'subtodo' && editingTarget.id === sub._id ? (
                                  <input
                                    autoFocus
                                    value={editText}
                                    onChange={(e) => setEditText(e.target.value)}
                                    maxLength={TEXT.todoText}
                                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitEdit(); } if (e.key === 'Escape') cancelEdit(); }}
                                    onBlur={commitEdit}
                                    className={`flex-1 text-sm min-w-0 bg-transparent outline-none border-b border-[#A39C8F]/40 ${sub.completed ? 'line-through text-[#A39C8F]' : 'text-[#EFECE7]'}`}
                                  />
                                ) : (
                                  <span className={`flex-1 text-sm min-w-0 break-words ${sub.completed ? 'line-through text-[#A39C8F]' : 'text-[#EFECE7]'}`}>
                                    {sub.text}
                                  </span>
                                )}
                                <div className="flex items-center gap-0.5 flex-shrink-0">
                                  {claimContext && subtaskClaimUnlocked && !sub.completed && (
                                    <ClaimControl
                                      claimedAccounts={subClaimedAccounts}
                                      currentUserId={claimContext.currentUserId}
                                      onClaim={() => { claimContext.onClaimSingle(sub._id); onShowToast?.(`Claimed "${sub.text}"`); }}
                                      onUnclaim={() => { claimContext.onUnclaim(sub._id); onShowToast?.(`Unclaimed "${sub.text}"`); }}
                                      onClaimSingle={() => { claimContext.onClaimSingle(sub._id); onShowToast?.(`Claimed "${sub.text}"`); }}
                                      singleUser
                                      plusClassName="opacity-0 group-hover/sub:opacity-100 transition-opacity"
                                    />
                                  )}
                                  <div className="flex items-center gap-0.5 opacity-0 group-hover/sub:opacity-100 transition-opacity">
                                    {!sub.completed && !isPendingTarget && (
                                      <IconBtn tooltip="Add step" onClick={(e) => { e.stopPropagation(); handlePromoteSubToChild(todo._id, sub._id); }}>
                                        <AddStepIcon />
                                      </IconBtn>
                                    )}
                                    {editingTarget?.id !== sub._id && (
                                      <IconBtn tooltip="Rename" onClick={(e) => { e.stopPropagation(); startEdit({ kind: 'subtodo', id: sub._id, todoId: todo._id }, sub.text); }}>
                                        <PencilIcon />
                                      </IconBtn>
                                    )}
                                    <IconBtn tooltip="Delete" danger onClick={() => confirmDelete({ kind: 'subtodo', todoId: sub._id, parentId: todo._id })}>
                                      <TrashIcon />
                                    </IconBtn>
                                  </div>
                                </div>
                              </div>
                              {isPendingTarget && (
                                <div className="flex items-center gap-2.5 px-3 py-3 border-b border-[#1C1C1C] last:border-b-0 bg-[#1A1A1A]">
                                  <div className="w-4 flex-shrink-0" />
                                  <div className="w-4 h-4 flex-shrink-0 border border-dashed border-[#383838]" />
                                  <input
                                    autoFocus
                                    value={subText}
                                    onChange={(e) => setSubText(e.target.value)}
                                    maxLength={TEXT.todoText}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleCommitPromotion();
                                      if (e.key === 'Escape') { setPendingPromotion(null); setSubText(''); }
                                    }}
                                    placeholder="Add new Subtask…"
                                    className="flex-1 bg-transparent text-sm text-[#EFECE7] placeholder-[#383838] outline-none"
                                  />
                                  {subText.trim() && (
                                    <button type="button" onClick={handleCommitPromotion} className="text-[11px]/[16px] text-[#A39C8F] hover:text-[#EFECE7] uppercase tracking-widest transition-colors">Add</button>
                                  )}
                                  <button type="button" onClick={() => { setPendingPromotion(null); setSubText(''); }} className="text-sm leading-none text-[#A39C8F] hover:text-[#EFECE7] transition-colors">×</button>
                                </div>
                              )}
                              </Fragment>
                            );
                          })}
                          {addingSubFor === todo._id && (
                            <div className="flex items-center gap-2.5 px-3 py-3 border-t border-[#1C1C1C] bg-[#1E1E1E]">
                              <div className="w-4 flex-shrink-0" />
                              <div className="w-4 h-4 flex-shrink-0 border border-dashed border-[#383838]" />
                              <input
                                autoFocus
                                value={subText}
                                onChange={(e) => setSubText(e.target.value)}
                                maxLength={TEXT.todoText}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleAddSub(todo._id);
                                  if (e.key === 'Escape') { setAddingSubFor(null); setSubText(''); }
                                }}
                                placeholder="Add new Task…"
                                className="flex-1 bg-transparent text-sm text-[#EFECE7] placeholder-[#383838] outline-none"
                              />
                              {subText.trim() && (
                                <button type="button" onClick={() => handleAddSub(todo._id)} className="text-[11px]/[16px] text-[#A39C8F] hover:text-[#EFECE7] uppercase tracking-widest transition-colors">Add</button>
                              )}
                              <button type="button" onClick={() => { setAddingSubFor(null); setSubText(''); }} className="text-sm leading-none text-[#A39C8F] hover:text-[#EFECE7] transition-colors">×</button>
                            </div>
                          )}
                        </div>
                      )}
                      {/* Add new section — visible for any collapsible todo (heading or structured) */}
                      {isCollapsible && (
                        <form
                          onSubmit={(e) => { e.preventDefault(); handleAddChild(todo._id); }}
                          className="flex items-center gap-3 px-4 py-4 border-t border-[#2E2E2E]"
                        >
                          <span className="w-5 flex-shrink-0 text-center text-[#383838] text-base leading-none select-none">+</span>
                          <input
                            value={newChildTexts[todo._id] ?? ''}
                            onChange={(e) => setNewChildTexts((prev) => ({ ...prev, [todo._id]: e.target.value }))}
                            maxLength={TEXT.todoText}
                            onKeyDown={(e) => { if (e.key === 'Escape') setNewChildTexts((prev) => ({ ...prev, [todo._id]: '' })); }}
                            placeholder="Add new Task…"
                            className="flex-1 bg-transparent text-sm text-[#EFECE7] placeholder-[#383838] outline-none"
                          />
                          {(newChildTexts[todo._id] ?? '').trim() && (
                            <button type="submit" className="text-[11px]/[16px] text-[#A39C8F] hover:text-[#EFECE7] uppercase tracking-widest transition-colors flex-shrink-0">Add</button>
                          )}
                        </form>
                      )}
                    </div>
                </Collapse>
              )}
            </div>
          );
        })}

        {/* New task input */}
        <div className="border border-[#2E2E2E] bg-[#232323]">
          <form onSubmit={handleAddTask} className="flex items-center gap-3 px-4 py-4">
            <span className="w-5 flex-shrink-0 text-center text-[#383838] text-base leading-none select-none">+</span>
            <input
              value={newTaskText}
              onChange={(e) => setNewTaskText(e.target.value)}
              maxLength={TEXT.todoText}
              placeholder="Add new Task Header…"
              className="flex-1 bg-transparent text-sm text-[#EFECE7] placeholder-[#383838] outline-none"
            />
            {newTaskText.trim() && (
              <button type="submit" className="text-[11px]/[16px] text-[#A39C8F] hover:text-[#EFECE7] uppercase tracking-widest transition-colors flex-shrink-0">
                Add
              </button>
            )}
          </form>
        </div>
      </div>

      {/* Confetti burst — large variant fires when an entire child section completes */}
      {confettiPos && (
        <Confetti
          x={confettiPos.x}
          y={confettiPos.y}
          onDone={() => { setConfettiPos(null); setConfettiLarge(false); }}
          count={confettiLarge ? 55 : 22}
          spread={confettiLarge ? 2.2 : 1}
          particleSize={confettiLarge ? 1.6 : 1}
          duration={confettiLarge ? 1600 : 900}
          particleDuration={confettiLarge ? 1400 : 850}
        />
      )}

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="Delete Task"
        message="This task will be permanently removed. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={executePendingDelete}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmDialog
        isOpen={revertConfirmOpen}
        title="Revert Changes"
        message="This will discard all unsaved changes and restore the last saved state. This cannot be undone."
        confirmLabel="Revert"
        cancelLabel="Keep Editing"
        destructive
        onConfirm={handleRevert}
        onCancel={() => setRevertConfirmOpen(false)}
      />
    </div>
  );
}
