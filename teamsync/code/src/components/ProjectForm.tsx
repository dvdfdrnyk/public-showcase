'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { isDemoRefusal } from '@/lib/demo';
import { importErrorMessage } from '@/lib/import-error';
import { PROJECT_NOT_SAVED } from '@/lib/project-save-error';
import { useRouter } from 'next/navigation';
import type { ProjectListItem, TodoItem } from '@/types/project';
import TagCombobox from './TagCombobox';
import { useIsDemo } from '@/components/demo/demo-client';
import ConfirmDialog from './ConfirmDialog';
import { usePresence } from '@/hooks/usePresence';
import { OVERLAY_EXIT_MS } from './ui/Overlay';
import Collapse, { COLLAPSE_MS } from './ui/Collapse';
import StepSwap from './ui/StepSwap';
import { motionMs } from '@/lib/motion';
import { parseMarkdown, type ParsedFields, type ParsedTodoGroup } from '@/lib/parseMarkdown';
import { normalizeSlug } from '@/lib/slugify';
import { BYTES, COUNT, RANGE, TEXT, tooLongMessage } from '@/lib/limits';
import { clipText, megabytes } from './text-limits';
import { errorText, isPlainSentence, logRefusal } from './error-text';
import ImportFromGitHubModal, {
  type ImportParsedFields,
  type ImportMeta,
} from './ImportFromGitHubModal';

/**
 * v2.1 polish (closes 2026-05-22-v21-new-project-prefetch.md): after a
 * successful CREATE, warm caches for the new project so the user's first
 * click into it from the list is instant.
 *
 * Two layers:
 *   1. `router.prefetch('/projects/${id}')` — Next.js App Router prefetches
 *      the RSC payload + JS bundle for the detail page.
 *   2. Fire-and-forget `fetch` calls to the supplementary endpoints the
 *      detail page hits. For an empty-state project these return cheap empty
 *      payloads, but they still take a network roundtrip each — prefetching
 *      them on form submit makes the detail render instant when the user
 *      navigates.
 *
 * Errors are swallowed: a prefetch failure is invisible to the user and the
 * detail page will fall back to a normal fetch on actual navigation.
 *
 * NOTE: Piece 1 from the original todo (cache form inputs into next page's
 * initial state via shared in-memory store) is intentionally NOT implemented
 * — the CREATE flow does NOT auto-navigate to `/projects/{id}`; it splices
 * the new project into the list and the user navigates via Link click. The
 * Link is hover-prefetched by Next.js + the explicit prefetch below covers
 * the programmatic-navigation case if Piece 1 ever gets added later.
 */
function prefetchNewProject(
  router: ReturnType<typeof useRouter>,
  projectId: string,
): void {
  try {
    router.prefetch(`/projects/${projectId}`);
  } catch {
    // useRouter.prefetch is a no-op outside an active router; ignore.
  }
  // Supplementary endpoints — fire in parallel, ignore errors.
  const endpoints = [
    `/api/projects/${projectId}`,
    `/api/projects/${projectId}/updates`,
    `/api/projects/${projectId}/activity?days=90`,
    `/api/tags`,
    `/api/accounts`,
  ];
  for (const url of endpoints) {
     
    fetch(url, { credentials: 'include' }).catch(() => {});
  }
}

/**
 * E-14 lean-payload follow-up: the /projects LIST + 30s-poll payloads no longer
 * ship the full `todos` tree — a list item carries only the `completion` counts.
 * The edit form's markdown import MERGES the parsed groups onto the project's
 * EXISTING todos, so it needs the real tree. When the form is opened from the
 * lean list its `project` prop has no `todos`; fetch the single project to
 * recover them. Returns null on ANY failure so the caller ABORTS the import
 * instead of PUTting a merge that would silently drop the existing tasks. (The
 * detail-page edit path already passes the full project, so no fetch fires
 * there — see the `project?.todos ??` short-circuit at the call site.)
 */
async function fetchProjectTodos(idOrSlug: string): Promise<TodoItem[] | null> {
  try {
    const res = await fetch(`/api/projects/${idOrSlug}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { project?: { todos?: TodoItem[] } };
    return data.project?.todos ?? [];
  } catch {
    return null;
  }
}

interface ProjectFormProps {
  mode: 'create' | 'edit';
  project?: ProjectListItem;
  availableTags: { slug: string; label: string }[];
  onSuccess: (project: ProjectListItem) => void;
  onCancel: () => void;
  onArchive?: () => void;
  onTagCreated?: (tag: { slug: string; label: string }) => void;
  onDirtyChange?: (dirty: boolean) => void;
  droppedFile?: File | null;
  onDropHandled?: () => void;
  onTodosImported?: (todos: TodoItem[]) => void;
  /** False when the server has no TRACKED_PATHS_ROOT: the form hides Paths (lib/tracked-paths.ts). */
  trackedPathsEnabled?: boolean;
}

// The form's limits are the server's, so every message quotes one set of numbers.
const MAX_PATHS = COUNT.trackedPaths;

// Approved by David (text pass 2026-12-18, rows 26–27).
const TRACKED_PATHS_OFF = 'Tracked folders are switched off on this server, so paths cannot be added.';
const IMPORTED_PATHS_SKIPPED = 'The imported file listed paths. They were skipped because tracked folders are switched off.';
// Approved by David (text pass group 10, Q13): the Auto and Hybrid descriptions when tracked
// folders are switched off. Manual, and both texts with tracked folders on, are unchanged.
const TRACKING_TEXT_FOLDERS_OFF = {
  auto: 'Activity comes from tracked folders, which are switched off on this server, so this project will not update on its own.',
  hybrid: 'Combines tracked folders with manual updates. Tracked folders are switched off on this server, so only manual updates count.',
} as const;

// Validation constants (lib/limits.ts, the server's own limits).
const TITLE_MAX = TEXT.projectTitle;
const DESCRIPTION_MAX = TEXT.projectDescription;
const BODY_MAX = TEXT.projectBody;
// A tracked folder is a path on the server's disk: the same limit as the
// server and the schema (TEXT.trackedPath).
const PATH_MAX = TEXT.trackedPath;
// E-11 Phase 5 (§4.7): changelog date-bucket label bound (mirrors the model's
// maxlength on Project.changelog_label + the PATCH route's server-side check).
const CHANGELOG_LABEL_MAX = TEXT.changelogLabel;
const CADENCE_RANGE = RANGE.changelogCadenceDays;
/** The largest `.md` file the form reads (the whole file is read into the browser). */
const IMPORT_FILE_MAX_BYTES = BYTES.projectImportFile;
// Approved by David (2026-12-21): a file too large to read. The size is
// BYTES.projectImportFile's own ("1 MB").
export const IMPORT_FILE_TOO_LARGE = `Choose a .md file under ${megabytes(BYTES.projectImportFile)}.`;


/**
 * Tags set from an import, held to what the tag field allows: labels cut to
 * TEXT.tagLabel (as its maxLength cuts a paste), one per slug, at most
 * COUNT.tagsPerProject.
 */
function limitTags(tags: { slug: string; label: string }[]): { slug: string; label: string }[] {
  const out: { slug: string; label: string }[] = [];
  const seen = new Set<string>();
  for (const tag of tags) {
    if (out.length >= COUNT.tagsPerProject) break;
    const label = clipText(tag.label, TEXT.tagLabel);
    const slug = (label === tag.label ? tag.slug : normalizeSlug(label)).slice(0, TEXT.tagSlug);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    out.push({ slug, label });
  }
  return out;
}

// No ASCII control characters (0x00–0x1F, 0x7F)
const NO_CONTROL_CHARS = /^[^\x00-\x1F\x7F]+$/;
// Same but allows tab (0x09) and newline (0x0A) for textarea
const NO_CONTROL_CHARS_MULTILINE = /^[^\x00-\x08\x0B-\x1F\x7F]*$/;
// Filesystem path: printable ASCII chars common in paths, no control chars
const PATH_PATTERN = /^[a-zA-Z0-9._\-/\\~: ()[\]@+#%{},'&=!]+$/;

function deriveModeFromPaths(paths: string): 'auto' | 'manual' {
  const hasNonEmpty = paths
    .split('\n')
    .map((p) => p.trim())
    .some((p) => p.length > 0);
  return hasNonEmpty ? 'auto' : 'manual';
}

/** A path row: its value and a stable id (React's key, and its error's key). */
interface PathRow {
  id: number;
  value: string;
  /** Added by "Add path": it opens (row 9) rather than showing at once. */
  appear?: boolean;
  /** Removed: it is closing, and no longer one of the form's paths. */
  leaving?: boolean;
}

function toPathRows(values: string[], firstId: number): PathRow[] {
  return values.map((value, i) => ({ id: firstId + i, value }));
}

/** The values of the rows that aren't leaving, in order. */
function liveValues(rows: PathRow[]): string[] {
  return rows.filter((r) => !r.leaving).map((r) => r.value);
}

/**
 * A field's error line (row 9): it opens its height, then fades in, and
 * closes the other way, keeping its words while it fades.
 */
function FieldError({ message }: { message: string | null | undefined }) {
  return (
    <Collapse open={!!message} unmountOnClose>
      <p className="pt-1 text-xs text-red-500">{message}</p>
    </Collapse>
  );
}

function parsePaths(raw: string): { path: string; type: string; branch: string | null }[] {
  return raw
    .split('\n')
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    .map((p) => ({ path: p, type: 'local', branch: null }));
}

export default function ProjectForm({
  mode,
  project,
  availableTags,
  onSuccess,
  onCancel,
  onArchive,
  onTagCreated,
  onDirtyChange,
  droppedFile,
  onDropHandled,
  onTodosImported,
  trackedPathsEnabled = true,
}: ProjectFormProps) {
  const router = useRouter();
  const [title, setTitle] = useState(project?.title ?? '');
  const [description, setDescription] = useState(project?.description ?? '');
  const [projectBody, setProjectBody] = useState(project?.project_body ?? '');
  // The path rows, each with a stable id (row 9: a removed row closes in its
  // own place, and its error stays with it). `pathInputs` is the live values,
  // in order; a row that is closing is no longer one of them.
  const [pathRows, setPathRows] = useState<PathRow[]>(() =>
    toPathRows(
      project?.paths.map((p) => p.path).filter(Boolean).length
        ? project!.paths.map((p) => p.path)
        : [''],
      0,
    ),
  );
  const nextPathId = useRef(pathRows.length);
  const pathInputs = useMemo(
    () => pathRows.filter((r) => !r.leaving).map((r) => r.value),
    [pathRows],
  );
  const [trackingMode, setTrackingMode] = useState<'auto' | 'manual' | 'hybrid'>(
    project?.tracking_mode ?? 'hybrid'
  );
  const [trackingOverridden, setTrackingOverridden] = useState(false);
  // E-11 Phase 5 (§4.7): changelog versioning convention. Cadence is held as a
  // string so an in-progress/empty number input doesn't force a NaN into state;
  // it's coerced to a positive integer at validate + submit time.
  const [changelogMode, setChangelogMode] = useState<'version' | 'date'>(
    project?.changelog_mode ?? 'date'
  );
  const [changelogCadence, setChangelogCadence] = useState<string>(
    String(project?.changelog_cadence_days ?? 7)
  );
  const [changelogLabel, setChangelogLabel] = useState(project?.changelog_label ?? '');
  const [changelogCadenceError, setChangelogCadenceError] = useState('');
  const [changelogLabelError, setChangelogLabelError] = useState('');
  const [addAsContributor, setAddAsContributor] = useState(false);
  // The demo copy has no Migrate wizard, so its hint below leaves it out.
  const demo = useIsDemo();
  const [selectedTags, setSelectedTags] = useState<{ slug: string; label: string }[]>(
    project?.tags ?? []
  );
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [pendingTodoGroups, setPendingTodoGroups] = useState<ParsedTodoGroup[]>([]);
  const [importedFileName, setImportedFileName] = useState<string | null>(null);
  const [importError, setImportError] = useState('');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [showConflictWarning, setShowConflictWarning] = useState(false);
  const [showEditImportWarning, setShowEditImportWarning] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importConfirmedRef = useRef(false);

  const [titleError, setTitleError] = useState('');
  const [descriptionError, setDescriptionError] = useState('');
  const [bodyError, setBodyError] = useState('');
  // Each path row's error, by the row's id.
  const [pathErrors, setPathErrors] = useState<Record<number, string | null>>({});
  // A markdown import listed paths while tracked folders are off: they were dropped.
  const [importedPathsSkipped, setImportedPathsSkipped] = useState(false);

  // ── Phase 16 D-21: GitHub-import wiring ────────────────────────────────
  // `showImportFromGitHub` toggles the sub-modal mount. `importMeta` is the
  // routing hinge: when non-null at submit time, the form POSTs to
  // /api/projects/import (Plan 16-02) instead of the standard create endpoint.
  // `classification` carries the value the user (or .team-sync.yml) chose
  // through the modal; it's added to the import request body but is NOT
  // surfaced as a form field (D-05 keeps it hidden in the standard create
  // flow — markdown import + manual create paths don't touch it).
  const [showImportFromGitHub, setShowImportFromGitHub] = useState(false);
  // Kept mounted while it fades out (v2.0.10 overlays).
  const importPresence = usePresence(showImportFromGitHub, OVERLAY_EXIT_MS);
  const [importMeta, setImportMeta] = useState<ImportMeta | null>(null);
  const [classification, setClassification] = useState<string>('');

  const isDirty = useMemo(() => {
    if (mode === 'create') {
      return (
        title.trim().length > 0 ||
        description.trim().length > 0 ||
        pathInputs.some((p) => p.trim().length > 0) ||
        selectedTags.length > 0
      );
    }
    // Edit mode: compare against original project values
    const origTitle = project?.title ?? '';
    const origDesc = project?.description ?? '';
    const origBody = project?.project_body ?? '';
    const origPaths = (project?.paths ?? []).map((p) => p.path).filter(Boolean);
    const currentPaths = pathInputs.map((p) => p.trim()).filter(Boolean);
    const origSlugs = new Set((project?.tags ?? []).map((t) => t.slug));
    const currentSlugs = new Set(selectedTags.map((t) => t.slug));
    // E-11 Phase 5: changelog settings participate in dirty-tracking so a
    // changelog-only edit still enables Save.
    const origChangelogMode = project?.changelog_mode ?? 'date';
    const origCadence = project?.changelog_cadence_days ?? 7;
    const origLabel = project?.changelog_label ?? '';
    return (
      title.trim() !== origTitle.trim() ||
      description.trim() !== origDesc.trim() ||
      projectBody !== origBody ||
      JSON.stringify(currentPaths) !== JSON.stringify(origPaths) ||
      selectedTags.some((t) => !origSlugs.has(t.slug)) ||
      (project?.tags ?? []).some((t) => !currentSlugs.has(t.slug)) ||
      changelogMode !== origChangelogMode ||
      Number(changelogCadence) !== origCadence ||
      changelogLabel.trim() !== origLabel.trim()
    );
  }, [mode, title, description, projectBody, pathInputs, selectedTags, project, changelogMode, changelogCadence, changelogLabel]);

  // A1 (v2.0.11): what a close would lose, for the modal's Discard prompt:
  // the fields above, plus what else the form holds that Save doesn't weigh
  // (an imported file or repo, the tasks it brought, a chosen tracking mode
  // and, in a new project, the body, the changelog settings and "add me").
  const hasUnsavedInput =
    isDirty ||
    importedFileName !== null ||
    importMeta !== null ||
    pendingTodoGroups.length > 0 ||
    trackingOverridden ||
    (mode === 'create' &&
      (projectBody.trim() !== '' ||
        changelogMode !== 'date' ||
        changelogCadence !== '7' ||
        changelogLabel.trim() !== '' ||
        addAsContributor));

  useEffect(() => {
    onDirtyChange?.(hasUnsavedInput);
  }, [hasUnsavedInput, onDirtyChange]);

  /** Replaces every path row (an import, a reset): new rows, shown at once. */
  function setPathInputs(values: string[]) {
    const rows = toPathRows(values, nextPathId.current);
    nextPathId.current += rows.length;
    setPathRows(rows);
    setPathErrors({});
  }

  function handlePathChange(id: number, value: string) {
    const nextRows = pathRows.map((r) => (r.id === id ? { ...r, value } : r));
    setPathRows(nextRows);
    if (!trackingOverridden) {
      setTrackingMode(deriveModeFromPaths(liveValues(nextRows).join('\n')));
    }
    if (pathErrors[id]) {
      setPathErrors((prev) => ({ ...prev, [id]: null }));
    }
  }

  function handleAddPath() {
    if (pathInputs.length >= MAX_PATHS) return;
    // A new row opens: its height, then it fades in (row 9).
    const id = nextPathId.current++;
    setPathRows((prev) => [...prev, { id, value: '', appear: true }]);
  }

  function handleRemovePath(id: number) {
    if (pathInputs.length <= 1) {
      setPathRows((prev) => prev.map((r) => (r.id === id ? { ...r, value: '' } : r)));
      if (!trackingOverridden) setTrackingMode('manual');
      setPathErrors({});
      return;
    }
    // The row closes where it is (fade, then height), then leaves.
    const exitMs = motionMs(COLLAPSE_MS);
    const nextRows =
      exitMs > 0
        ? pathRows.map((r) => (r.id === id ? { ...r, leaving: true } : r))
        : pathRows.filter((r) => r.id !== id);
    setPathRows(nextRows);
    if (exitMs > 0) {
      setTimeout(() => setPathRows((prev) => prev.filter((r) => r.id !== id)), exitMs);
    }
    setPathErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (!trackingOverridden) {
      setTrackingMode(deriveModeFromPaths(liveValues(nextRows).join('\n')));
    }
  }

  function handleTrackingModeChange(value: 'auto' | 'manual' | 'hybrid') {
    setTrackingMode(value);
    setTrackingOverridden(true);
  }

  function handleAddTag(tag: { slug: string; label: string }) {
    setSelectedTags((prev) => {
      if (prev.some((t) => t.slug === tag.slug)) return prev;
      if (prev.length >= COUNT.tagsPerProject) return prev;
      return [...prev, tag];
    });
    if (!availableTags.some((t) => t.slug === tag.slug)) {
      onTagCreated?.(tag);
    }
  }

  function handleRemoveTag(slug: string) {
    setSelectedTags((prev) => prev.filter((t) => t.slug !== slug));
  }

  function applyParsedFields(parsed: ParsedFields): void {
    setTitle(parsed.title);
    setDescription(parsed.description);
    setProjectBody(parsed.body);
    // With tracked folders off the server refuses any new path, so an import's
    // "## Paths" is skipped (and the project's stored paths are left alone)
    // rather than failing the save.
    const importedPaths = trackedPathsEnabled ? parsed.paths : [];
    setImportedPathsSkipped(!trackedPathsEnabled && parsed.paths.length > 0);
    if (trackedPathsEnabled) setPathInputs(parsed.paths.length ? parsed.paths : ['']);
    if (parsed.tags.length > 0) {
      setSelectedTags(
        limitTags(parsed.tags.map((label) => ({ slug: normalizeSlug(label), label })))
      );
    }
    if (importedPaths.length > 0) {
      setTrackingMode('auto');
      setTrackingOverridden(false);
    } else {
      setTrackingMode('manual');
    }
    if (parsed.todoGroups && parsed.todoGroups.length > 0) {
      setPendingTodoGroups(parsed.todoGroups);
    }
  }

  /** A file too large to read is refused before it is read, on the import line. */
  function refuseLargeFile(file: File): boolean {
    if (file.size <= IMPORT_FILE_MAX_BYTES) return false;
    setImportError(IMPORT_FILE_TOO_LARGE);
    return true;
  }

  function handleFile(file: File): void {
    if (refuseLargeFile(file)) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      const parsed = parseMarkdown(text);
      if (!parsed.title) {
        setImportError('No title found — file must contain a # heading.');
        return;
      }
      applyParsedFields(parsed);
      setImportedFileName(file.name);
      setImportError('');
    };
    reader.readAsText(file, 'UTF-8');
  }

  function initiateImport(file: File): void {
    if (refuseLargeFile(file)) return;
    if (isDirty) {
      setPendingFile(file);
      setShowConflictWarning(true);
    } else {
      handleFile(file);
    }
  }

  function handleFileInputChange(e: React.ChangeEvent<HTMLInputElement>): void {
    const file = e.target.files?.[0];
    if (file) {
      if (importConfirmedRef.current) {
        importConfirmedRef.current = false;
        handleFile(file);
      } else {
        initiateImport(file);
      }
    }
    e.target.value = ''; // allow re-selection of same file
  }

  function clearImport(): void {
    if (mode === 'edit') {
      setImportedFileName(null);
      setImportError('');
      setPendingTodoGroups([]);
      return;
    }
    setTitle('');
    setDescription('');
    setProjectBody('');
    setPathInputs(['']);
    setSelectedTags([]);
    setTrackingMode('manual');
    setTrackingOverridden(false);
    setImportedFileName(null);
    setImportError('');
    setPendingFile(null);
    setShowConflictWarning(false);
    setPendingTodoGroups([]);
  }

  useEffect(() => {
    if (droppedFile) {
      // A file too large to read is refused on the import line, with nothing to confirm first.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- react to a parent-supplied dropped file (prop-driven side effect); genuine effect
      if (!refuseLargeFile(droppedFile)) {
        if (mode === 'edit') {
          setPendingFile(droppedFile);
          setShowEditImportWarning(true);
        } else {
          initiateImport(droppedFile);
        }
      }
      onDropHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [droppedFile]);

  function validate(): boolean {
    let valid = true;

    // Title
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setTitleError('Title is required.');
      valid = false;
    } else if (trimmedTitle.length > TITLE_MAX) {
      setTitleError(tooLongMessage('Title', TITLE_MAX));
      valid = false;
    } else if (!NO_CONTROL_CHARS.test(trimmedTitle)) {
      setTitleError('Title contains invalid characters.');
      valid = false;
    } else {
      setTitleError('');
    }

    // Description
    const trimmedDescription = description.trim();
    if (trimmedDescription.length > DESCRIPTION_MAX) {
      setDescriptionError(tooLongMessage('Description', DESCRIPTION_MAX));
      valid = false;
    } else if (trimmedDescription && !NO_CONTROL_CHARS_MULTILINE.test(trimmedDescription)) {
      setDescriptionError('Description contains invalid characters.');
      valid = false;
    } else {
      setDescriptionError('');
    }

    // Body: typing stops at its maxLength; an imported body can be longer.
    if (projectBody.length > BODY_MAX) {
      setBodyError(tooLongMessage('Body', BODY_MAX));
      valid = false;
    } else {
      setBodyError('');
    }

    // Paths
    const newPathErrors: Record<number, string | null> = {};
    for (const row of pathRows) {
      if (row.leaving) continue;
      const trimmed = row.value.trim();
      newPathErrors[row.id] = !trimmed
        ? null
        : trimmed.length > PATH_MAX
          ? tooLongMessage('Path', PATH_MAX)
          : !PATH_PATTERN.test(trimmed)
            ? 'Path contains invalid characters.'
            : null;
    }
    setPathErrors(newPathErrors);
    if (Object.values(newPathErrors).some((e) => e !== null)) valid = false;

    // Changelog cadence — a positive integer. Only user-editable (and shown) in
    // date mode, so only surface the inline error there; submit sanitizes anyway.
    if (changelogMode === 'date') {
      const cadenceNum = Number(changelogCadence);
      if (
        changelogCadence.trim() === '' ||
        !Number.isInteger(cadenceNum) ||
        cadenceNum < CADENCE_RANGE.min ||
        cadenceNum > CADENCE_RANGE.max
      ) {
        setChangelogCadenceError('Cadence must be a positive whole number of days.');
        valid = false;
      } else {
        setChangelogCadenceError('');
      }
    } else {
      setChangelogCadenceError('');
    }

    // Changelog label — optional, length-bounded, no control chars.
    const trimmedLabel = changelogLabel.trim();
    if (trimmedLabel.length > CHANGELOG_LABEL_MAX) {
      setChangelogLabelError(tooLongMessage('Label', CHANGELOG_LABEL_MAX));
      valid = false;
    } else if (trimmedLabel && !NO_CONTROL_CHARS.test(trimmedLabel)) {
      setChangelogLabelError('Label contains invalid characters.');
      valid = false;
    } else {
      setChangelogLabelError('');
    }

    return valid;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (!validate()) return;
    setIsSubmitting(true);

    try {
      // E-11 Phase 5 (§4.7): sanitize changelog settings for the wire body.
      // Computed HERE (before the import branch) so the GitHub-import path can
      // persist them too — v2.0.5 P5 fix: imported projects previously omitted
      // these and silently fell back to the schema default (changelog_mode:'date').
      // Cadence falls back to 7 when non-positive/non-integer (validate() already
      // gates the visible date-mode input); label is trimmed and omitted if empty.
      const cadenceNum = Number(changelogCadence);
      const changelogCadenceDays =
        Number.isInteger(cadenceNum) && cadenceNum >= CADENCE_RANGE.min && cadenceNum <= CADENCE_RANGE.max
          ? cadenceNum
          : 7;
      const changelogLabelTrimmed = changelogLabel.trim();

      // ── Phase 16 D-21: GitHub-import routing branch ────────────────────
      // When `importMeta` is set (populated by ImportFromGitHubModal's
      // onImport callback after a successful probe), the form POSTs to
      // /api/projects/import (Plan 16-02 D-18) instead of the standard
      // create endpoint. The route accepts `_import_meta` carrying the
      // shape data (owner, name, default_branch, yml_exists,
      // yml_was_malformed, detected_sections) while re-running the probe
      // server-side for state (D-17 step 1). On 201 success: redirect to
      // `redirect_to` from the response. On 409 already_linked: navigate
      // to the existing project. On any other non-2xx: surface to UI via
      // titleError (matches the standard create-flow error UX).
      if (mode === 'create' && importMeta) {
        const parsedPathsForImport = parsePaths(pathInputs.join('\n'));
        const importBody: Record<string, unknown> = {
          url: importMeta.url,
          // Read from local `classification` state (mirrors importMeta but
          // would pick up any future in-form edits if D-05 stops hiding it).
          classification: classification || importMeta.classification,
          title: title.trim(),
          description: description.trim() || undefined,
          paths: parsedPathsForImport,
          tags: selectedTags,
          tracking_mode: trackingMode,
          // v2.0.5 P5 fix: carry the changelog-versioning settings on the
          // GitHub-import path too (previously omitted → schema-default fallback).
          changelog_mode: changelogMode,
          changelog_cadence_days: changelogCadenceDays,
          changelog_label: changelogLabelTrimmed || undefined,
          _import_meta: {
            owner: importMeta.owner,
            name: importMeta.name,
            default_branch: importMeta.default_branch,
            yml_exists: importMeta.yml_exists,
            yml_was_malformed: importMeta.yml_was_malformed,
            detected_sections: importMeta.detected_sections,
          },
        };
        const importRes = await fetch('/api/projects/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(importBody),
        });
        if (importRes.status === 201) {
          const json = (await importRes.json().catch(() => ({}))) as {
            project_id?: string;
            redirect_to?: string;
          };
          if (json.redirect_to) {
            router.push(json.redirect_to);
          } else if (json.project_id) {
            router.push(`/projects/${json.project_id}`);
          }
          return;
        }
        // The demo copy's refusal (over its daily saves or size): its toast says why.
        if (isDemoRefusal(importRes)) return;
        if (importRes.status === 409) {
          const json = (await importRes.json().catch(() => ({}))) as {
            project_id?: string;
            project_title?: string;
          };
          if (json.project_id) {
            router.push(`/projects/${json.project_id}`);
          }
          return;
        }
        const errBody = (await importRes.json().catch(() => ({}))) as {
          error?: string;
          detail?: string;
        };
        // Same as the probe step (ImportFromGitHubModal): an expired GitHub
        // session goes to sign-in and comes back here.
        if (importRes.status === 401 && errBody.error === 'session_expired') {
          const returnTo = encodeURIComponent(window.location.pathname);
          // A full page load: /login reads the session on the server.
          window.location.assign(`/login?error=session_expired&return_to=${returnTo}`);
          return;
        }
        logRefusal('project import', importRes.status, errBody.error);
        // The route's detail is shown only when it is a plain sentence.
        setTitleError(errorText(importErrorMessage(errBody.error, errBody.detail), importErrorMessage(undefined)));
        return;
      }

      let res: Response;

      const parsedPaths = parsePaths(pathInputs.join('\n'));
      if (mode === 'create') {
        const body: Record<string, unknown> = {
          title: title.trim(),
          description: description.trim() || undefined,
          project_body: projectBody,
          tracking_mode: trackingMode,
          paths: parsedPaths,
          tags: selectedTags,
          add_creator_as_contributor: addAsContributor,
          changelog_mode: changelogMode,
          changelog_cadence_days: changelogCadenceDays,
          changelog_label: changelogLabelTrimmed || undefined,
        };
        res = await fetch('/api/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      } else {
        const body: Record<string, unknown> = {
          title: title.trim(),
          description: description.trim() || undefined,
          project_body: projectBody,
          tracking_mode: trackingMode,
          paths: parsedPaths,
          changelog_mode: changelogMode,
          changelog_cadence_days: changelogCadenceDays,
          changelog_label: changelogLabelTrimmed || undefined,
        };
        res = await fetch(`/api/projects/${project!._id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      }

      if (!res.ok) {
        // The demo copy's refusal (over its daily saves or size): its toast says why.
        if (isDemoRefusal(res)) return;
        const data = await res.json().catch(() => ({}));
        const raw = (data as { error?: unknown }).error;
        logRefusal('project save', res.status, raw);
        // Only a plain sentence (a limit template such as "Title must be 120
        // characters or fewer.") is shown; a code or developer text never is.
        const apiError = isPlainSentence(raw) ? raw.trim() : '';
        if (res.status === 401) {
          setTitleError('Your session has expired. Sign in again and retry.');
        } else if (res.status === 403) {
          setTitleError('You do not have permission to change this project.');
        } else if (res.status === 404) {
          setTitleError('This project no longer exists. It may have been deleted.');
        } else if (res.status === 400) {
          setTitleError(apiError || PROJECT_NOT_SAVED);
        } else if (res.status === 429) {
          setTitleError('Too many saves in a short time. Try again in a minute.');
        } else {
          setTitleError(apiError || 'Something went wrong. Try again.');
        }
        return;
      }

      const data = await res.json();
      const updated: ProjectListItem = (data as { project: ProjectListItem }).project ?? data;

      if (mode === 'edit' && project) {
        const originalSlugs = new Set((project.tags ?? []).map((t) => t.slug));
        const currentSlugs = new Set(selectedTags.map((t) => t.slug));

        const toAdd = selectedTags.filter((t) => !originalSlugs.has(t.slug));
        const toRemove = (project.tags ?? []).filter((t) => !currentSlugs.has(t.slug));

        await Promise.all([
          ...toAdd.map((tag) =>
            fetch(`/api/projects/${project._id}/tags`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ label: tag.label }),
            })
          ),
          ...toRemove.map((tag) =>
            fetch(`/api/projects/${project._id}/tags/${tag.slug}`, {
              method: 'DELETE',
            })
          ),
        ]);

        const updatedWithTags: ProjectListItem = { ...updated, tags: selectedTags };
        onSuccess(updatedWithTags);

        if (pendingTodoGroups.length > 0) {
          const newTodos: TodoItem[] = pendingTodoGroups.map((g) => ({
            _id: crypto.randomUUID(),
            text: clipText(g.text, TEXT.todoText),
            completed: false,
            completed_at: null,
            created_at: new Date().toISOString(),
            subtodos: g.subtodos.map((s) => ({
              _id: crypto.randomUUID(),
              text: clipText(s, TEXT.todoText),
              completed: false,
              completed_at: null,
              created_at: new Date().toISOString(),
            })),
            children: g.children?.map((c) => ({
              _id: crypto.randomUUID(),
              text: clipText(c.text, TEXT.todoText),
              subtodos: c.subtodos.map((s) => ({
                _id: crypto.randomUUID(),
                text: clipText(s, TEXT.todoText),
                completed: false,
                completed_at: null,
                created_at: new Date().toISOString(),
              })),
            })) ?? [],
          }));
          // Recover the existing todos so the import MERGES rather than
          // clobbers. `project.todos` is present on the detail-page edit path;
          // on the lean /projects list it is absent, so fetch the full project.
          // Abort (leave server todos untouched, keep pending for retry) if we
          // can't load them — never PUT a merge that would drop existing tasks.
          const existingTodos =
            project?.todos ?? (await fetchProjectTodos(String(project!._id)));
          if (existingTodos === null) {
            setTitleError(
              'Project details saved, but the task import was skipped — could not load existing tasks. Please retry the import.',
            );
            return;
          }
          const merged = [...existingTodos, ...newTodos];
          const todosRes = await fetch(`/api/projects/${project!._id}/todos`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ todos: merged }),
          });
          if (todosRes.ok) {
            const todosData = await todosRes.json() as { todos: TodoItem[] };
            onTodosImported?.(todosData.todos);
          }
          setPendingTodoGroups([]);
        }
        return;
      }

      onSuccess(updated);
      // v2.1 polish: warm caches for the new project so the first click into
      // it is instant. No-op for edit mode (already handled in the early-return
      // branch above). See prefetchNewProject docstring for rationale.
      if (mode === 'create' && updated._id) {
        prefetchNewProject(router, String(updated._id));
      }
      // Save imported todos if any (create mode)
      if (pendingTodoGroups.length > 0) {
        const newTodos: TodoItem[] = pendingTodoGroups.map((g) => ({
          _id: crypto.randomUUID(),
          text: clipText(g.text, TEXT.todoText),
          completed: false,
          completed_at: null,
          created_at: new Date().toISOString(),
          subtodos: g.subtodos.map((s) => ({
            _id: crypto.randomUUID(),
            text: clipText(s, TEXT.todoText),
            completed: false,
            completed_at: null,
            created_at: new Date().toISOString(),
          })),
          children: g.children?.map((c) => ({
            _id: crypto.randomUUID(),
            text: clipText(c.text, TEXT.todoText),
            subtodos: c.subtodos.map((s) => ({
              _id: crypto.randomUUID(),
              text: clipText(s, TEXT.todoText),
              completed: false,
              completed_at: null,
              created_at: new Date().toISOString(),
            })),
          })) ?? [],
        }));
        const todosRes = await fetch(`/api/projects/${updated._id}/todos`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ todos: newTodos }),
        });
        if (todosRes.ok) {
          const todosData = await todosRes.json() as { todos: TodoItem[] };
          onTodosImported?.(todosData.todos);
        }
        setPendingTodoGroups([]);
      }
    } catch {
      setTitleError('Network error. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {/* Import from Markdown */}
      <div className="flex flex-col gap-2">
        {/* Import button or filename badge */}
        {importedFileName ? (
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#A39C8F]">
              <span className="text-[#EFECE7]">✓</span>{' '}
              <span className="font-mono">{importedFileName}</span>
            </span>
            <button
              type="button"
              onClick={clearImport}
              className="text-xs text-[#A39C8F] hover:text-[#EFECE7] transition-colors leading-none"
              aria-label="Clear import"
            >
              ×
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (mode === 'edit') {
                  setShowEditImportWarning(true);
                } else {
                  fileInputRef.current?.click();
                }
              }}
              className="self-start text-xs text-[#A39C8F] border border-[#2E2E2E] btn-trim btn-pad-1.5 hover:text-[#EFECE7] hover:border-[#EFECE7] uppercase tracking-widest transition-colors"
            >
              ↑ Import from Markdown
            </button>
            {/* Phase 16 D-21: sibling GitHub-import button. Hidden in edit mode
                because /api/projects/import only creates new projects — editing
                an existing project to import a GitHub repo would change its
                identity, which is out of scope for Phase 16 (D-22 deferrals). */}
            {mode === 'create' && (
              <button
                type="button"
                onClick={() => setShowImportFromGitHub(true)}
                className="self-start text-xs text-[#A39C8F] border border-[#2E2E2E] btn-trim btn-pad-1.5 hover:text-[#EFECE7] hover:border-[#EFECE7] uppercase tracking-widest transition-colors"
              >
                ↑ Import from GitHub
              </button>
            )}
          </div>
        )}

        {/* Hidden file input */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,text/markdown"
          className="hidden"
          onChange={handleFileInputChange}
        />

        {/* Parse error */}
        {importError && (
          <p className="text-xs text-red-500">{importError}</p>
        )}

        {/* Divider between import section and form fields */}
        <div className="border-t border-[#2E2E2E]" />
      </div>

      {/* Title */}
      <div>
        <label className="block text-xs font-medium text-[#A39C8F] mb-1 uppercase tracking-widest" htmlFor="proj-title">
          Title <span className="text-[#EFECE7]">*</span>
        </label>
        <input
          id="proj-title"
          type="text"
          value={title}
          onChange={(e) => { setTitle(e.target.value); if (titleError) setTitleError(''); }}
          maxLength={TITLE_MAX}
          className="w-full border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-sm text-[#EFECE7] placeholder:text-[#A39C8F] focus:outline-none focus:border-[#EFECE7] transition-colors"
          placeholder="Project title"
        />
        <FieldError message={titleError} />
      </div>

      {/* Description */}
      <div>
        <label className="block text-xs font-medium text-[#A39C8F] mb-1 uppercase tracking-widest" htmlFor="proj-desc">
          Description
        </label>
        <textarea
          id="proj-desc"
          value={description}
          onChange={(e) => { setDescription(e.target.value); if (descriptionError) setDescriptionError(''); }}
          maxLength={DESCRIPTION_MAX}
          rows={3}
          className="w-full border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-sm text-[#EFECE7] placeholder:text-[#A39C8F] focus:outline-none focus:border-[#EFECE7] transition-colors resize-none"
          placeholder="Optional description"
        />
        <FieldError message={descriptionError} />
      </div>

      {/* Project body */}
      <div>
        <label className="block text-xs font-medium text-[#A39C8F] mb-1 uppercase tracking-widest" htmlFor="proj-body">
          Body <span className="ml-1 font-normal normal-case text-[#A39C8F]">— supports markdown</span>
        </label>
        <textarea
          id="proj-body"
          value={projectBody}
          onChange={(e) => { setProjectBody(e.target.value); if (bodyError) setBodyError(''); }}
          maxLength={BODY_MAX}
          rows={6}
          className="w-full border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-sm text-[#EFECE7] placeholder:text-[#A39C8F] focus:outline-none focus:border-[#EFECE7] transition-colors resize-y font-mono"
          placeholder="Extended project notes, links, context… (markdown supported)"
        />
        <FieldError message={bodyError} />
      </div>

      {/* Paths: hidden when tracked folders are off (no TRACKED_PATHS_ROOT). */}
      {!trackedPathsEnabled ? (
        <div>
          <label className="block text-xs font-medium text-[#A39C8F] mb-1 uppercase tracking-widest">Paths</label>
          <p className="text-xs text-[#A39C8F]">{TRACKED_PATHS_OFF}</p>
          {importedPathsSkipped && <p className="mt-1 text-xs text-[#A39C8F]">{IMPORTED_PATHS_SKIPPED}</p>}
        </div>
      ) : (
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-xs font-medium text-[#A39C8F] uppercase tracking-widest">
            Paths
            <span className="ml-1 font-normal normal-case text-[#A39C8F]">
              ({pathInputs.length}/{MAX_PATHS})
            </span>
          </label>
          {pathInputs.length < MAX_PATHS && (
            <button
              type="button"
              onClick={handleAddPath}
              className="flex items-center gap-1 text-xs text-[#A39C8F] hover:text-[#EFECE7] uppercase tracking-widest transition-colors"
            >
              <span className="text-base leading-none">+</span> Add path
            </button>
          )}
        </div>
        {/* Each row carries its 6 px above (not a flex gap), so a closing
            row's space closes with it. */}
        <div className="flex flex-col -mt-1.5">
          {pathRows.map((row) => (
            <Collapse key={row.id} open={!row.leaving} unmountOnClose appear={row.appear}>
              <div className="flex items-center gap-1.5 pt-1.5">
                <input
                  type="text"
                  value={row.value}
                  onChange={(e) => handlePathChange(row.id, e.target.value)}
                  maxLength={PATH_MAX}
                  className="flex-1 border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-sm text-[#EFECE7] font-mono placeholder:text-[#A39C8F] focus:outline-none focus:border-[#EFECE7] transition-colors"
                  placeholder="/path/to/project"
                />
                <button
                  type="button"
                  onClick={() => handleRemovePath(row.id)}
                  className="flex-shrink-0 w-7 h-[38px] flex items-center justify-center border border-[#2E2E2E] text-[#A39C8F] hover:border-[#EFECE7] hover:text-[#EFECE7] transition-colors text-base leading-none"
                  aria-label="Remove path"
                >
                  ×
                </button>
              </div>
              <FieldError message={pathErrors[row.id]} />
            </Collapse>
          ))}
        </div>
      </div>
      )}

      {/* Tracking mode */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-xs font-medium text-[#A39C8F] uppercase tracking-widest">
            Tracking mode
          </label>
          {trackingOverridden && (
            <span className="flex items-center gap-2 text-xs text-[#A39C8F]">
              Manual override active
              <button
                type="button"
                onClick={() => {
                  setTrackingOverridden(false);
                  setTrackingMode(deriveModeFromPaths(pathInputs.join('\n')));
                }}
                className="text-[#A39C8F] hover:text-[#EFECE7] uppercase tracking-widest transition-colors underline"
              >
                reset
              </button>
            </span>
          )}
        </div>
        <div className="flex items-stretch gap-0 border border-[#2E2E2E]">
          {(['auto', 'hybrid', 'manual'] as const).map((m, i) => (
            <button
              key={m}
              type="button"
              onClick={() => handleTrackingModeChange(m)}
              className={`flex-1 btn-trim btn-pad-2 text-xs uppercase tracking-widest transition-colors text-center ${
                i > 0 ? 'border-l border-[#2E2E2E]' : ''
              } ${
                trackingMode === m
                  ? 'bg-[#EFECE7] text-[#121212] border-[#EFECE7]'
                  : 'bg-transparent text-[#A39C8F] hover:text-[#EFECE7]'
              }`}
            >
              {m.charAt(0).toUpperCase() + m.slice(1)}
            </button>
          ))}
        </div>
        {/* Row 9: the helper line changes with the mode: the old line fades
            out, the height moves, the new one fades in (200 ms). */}
        <StepSwap stepKey={trackingMode} focusStep={false} className="mt-2">
        <p className="text-xs text-[#A39C8F] leading-relaxed">
          {trackingMode === 'auto' && (trackedPathsEnabled ? 'Activity is tracked automatically via file paths. Changes to watched directories update the project\'s last-active time.' : TRACKING_TEXT_FOLDERS_OFF.auto)}
          {trackingMode === 'manual' && 'Activity is logged manually. Use the "working on today" toggle to mark this project as active.'}
          {trackingMode === 'hybrid' && (trackedPathsEnabled ? 'Combines automatic path tracking with manual overrides. Either method can mark the project as active.' : TRACKING_TEXT_FOLDERS_OFF.hybrid)}
        </p>
        </StepSwap>
      </div>

      {/* Changelog versioning (E-11 Phase 5 §4.7) */}
      <div>
        <label className="block text-xs font-medium text-[#A39C8F] mb-2 uppercase tracking-widest">
          Changelog versioning
        </label>
        <div className="flex items-stretch gap-0 border border-[#2E2E2E]">
          {([
            ['date', 'Date-bucketed'],
            ['version', 'Version'],
          ] as const).map(([m, modeLabel], i) => (
            <button
              key={m}
              type="button"
              onClick={() => setChangelogMode(m)}
              aria-pressed={changelogMode === m}
              className={`flex-1 btn-trim btn-pad-2 text-xs uppercase tracking-widest transition-colors text-center ${
                i > 0 ? 'border-l border-[#2E2E2E]' : ''
              } ${
                changelogMode === m
                  ? 'bg-[#EFECE7] text-[#121212] border-[#EFECE7]'
                  : 'bg-transparent text-[#A39C8F] hover:text-[#EFECE7]'
              }`}
            >
              {modeLabel}
            </button>
          ))}
        </div>
        <StepSwap stepKey={changelogMode} focusStep={false} className="mt-2">
        <p className="text-xs text-[#A39C8F] leading-relaxed">
          {changelogMode === 'date'
            ? 'One changelog file per time bucket under .teamsync/changelog/ (e.g. 2026-07-01-mvp.md).'
            : 'One changelog file per version tag under .teamsync/changelog/ (e.g. v2.0.5.md).'}
        </p>
        </StepSwap>

        {/* Cadence and Label, only meaningful in date mode. Row 9: they open
            their height, then fade in (and close the other way). */}
        <Collapse open={changelogMode === 'date'} unmountOnClose>
          <div className="pt-3">
            <label
              className="block text-xs font-medium text-[#A39C8F] mb-1 uppercase tracking-widest"
              htmlFor="proj-changelog-cadence"
            >
              Cadence
              <span className="ml-1 font-normal normal-case text-[#A39C8F]">— days per bucket</span>
            </label>
            <input
              id="proj-changelog-cadence"
              type="number"
              min={CADENCE_RANGE.min}
              max={CADENCE_RANGE.max}
              step={1}
              value={changelogCadence}
              onChange={(e) => {
                setChangelogCadence(e.target.value);
                if (changelogCadenceError) setChangelogCadenceError('');
              }}
              className="w-full border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-sm text-[#EFECE7] placeholder:text-[#A39C8F] focus:outline-none focus:border-[#EFECE7] transition-colors"
              placeholder="7"
            />
            <FieldError message={changelogCadenceError} />
          </div>

        {/* Optional label — only meaningful in date mode (appended to date buckets),
            so it appears only when Date-bucketed is selected (mirrors Cadence above). */}
          <div className="pt-3">
            <label
              className="block text-xs font-medium text-[#A39C8F] mb-1 uppercase tracking-widest"
              htmlFor="proj-changelog-label"
            >
              Label
              <span className="ml-1 font-normal normal-case text-[#A39C8F]">— optional, appended to date buckets</span>
            </label>
            <input
              id="proj-changelog-label"
              type="text"
              value={changelogLabel}
              onChange={(e) => { setChangelogLabel(e.target.value); if (changelogLabelError) setChangelogLabelError(''); }}
              maxLength={CHANGELOG_LABEL_MAX}
              className="w-full border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-sm text-[#EFECE7] placeholder:text-[#A39C8F] focus:outline-none focus:border-[#EFECE7] transition-colors"
              placeholder="mvp"
            />
            <FieldError message={changelogLabelError} />
          </div>
        </Collapse>
      </div>

      {/* Tags */}
      <div>
        <label className="block text-xs font-medium text-[#A39C8F] mb-1 uppercase tracking-widest">Tags</label>
        <TagCombobox
          availableTags={availableTags}
          selectedTags={selectedTags}
          onAdd={handleAddTag}
          onRemove={handleRemoveTag}
        />
      </div>

      {/* Add-me-as-contributor toggle (create mode only) */}
      {mode === 'create' && (
        <div>
          <label className="flex items-center gap-2 text-xs text-[#EFECE7] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={addAsContributor}
              onChange={(e) => setAddAsContributor(e.target.checked)}
              className="w-4 h-4 accent-[#EFECE7] cursor-pointer"
            />
            <span>Add me as a contributor on this project</span>
          </label>
          {!demo && (
            <p className="text-[11px]/[16px] text-[#A39C8F] mt-1 ml-6">
              Needed for some actions, such as moving the project to GitHub. Leave it unchecked to start with no contributors.
            </p>
          )}
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center justify-between pt-2 border-t border-[#2E2E2E]">
        <div>
          {mode === 'edit' && onArchive && (
            <button
              type="button"
              onClick={onArchive}
              className="text-xs text-[#A39C8F] hover:text-[#EFECE7] uppercase tracking-widest transition-colors"
            >
              Archive project
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="btn-trim btn-pad-2 text-xs font-medium text-[#A39C8F] border border-[#2E2E2E] bg-transparent uppercase tracking-widest hover:border-[#EFECE7] hover:text-[#EFECE7] transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting || !isDirty}
            className="inline-flex items-center gap-2 btn-trim btn-pad-2 text-xs font-medium text-[#121212] bg-[#EFECE7] border border-[#EFECE7] uppercase tracking-widest hover:bg-transparent hover:text-[#EFECE7] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {isSubmitting && (
              <span className="inline-block w-4 h-4 border-2 border-[#121212] border-t-transparent rounded-full animate-spin" />
            )}
            <span>{mode === 'create' ? 'Create project' : 'Save changes'}</span>
          </button>
        </div>
      </div>
    </form>

      <ConfirmDialog
        isOpen={showEditImportWarning}
        title="Import from Markdown"
        message="Importing will overwrite this project's current values."
        confirmLabel={pendingFile ? 'Import' : 'Browse file'}
        cancelLabel="Cancel"
        onConfirm={() => {
          setShowEditImportWarning(false);
          if (pendingFile) {
            const file = pendingFile;
            setPendingFile(null);
            handleFile(file);
          } else {
            importConfirmedRef.current = true;
            fileInputRef.current?.click();
          }
        }}
        onCancel={() => {
          setShowEditImportWarning(false);
          setPendingFile(null);
        }}
      />

      <ConfirmDialog
        isOpen={showConflictWarning}
        title="Import from Markdown"
        message="Importing will replace values you've already entered."
        confirmLabel="Import anyway"
        cancelLabel="Cancel"
        onConfirm={() => {
          const file = pendingFile;
          setPendingFile(null);
          setShowConflictWarning(false);
          if (file) handleFile(file);
        }}
        onCancel={() => {
          setPendingFile(null);
          setShowConflictWarning(false);
        }}
      />

      {/* Phase 16 D-21: GitHub-import sub-modal mount. Fires onImport with
          parsed fields + import meta; the form's submit handler routes to
          /api/projects/import when importMeta is non-null. */}
      {importPresence.mounted && (
        <ImportFromGitHubModal
          isOpen={showImportFromGitHub}
          onClose={() => setShowImportFromGitHub(false)}
          onImport={(parsed: ImportParsedFields, meta: ImportMeta) => {
            // Map the GitHub-import payload (D-05) onto the form's existing
            // markdown-shaped state. paths/tags arrive in different shapes
            // here than parseMarkdown emits, so we adapt at the boundary
            // rather than overload applyParsedFields.
            setTitle(parsed.title);
            setDescription(parsed.description);
            setPathInputs(
              parsed.paths.length ? parsed.paths.map((p) => p.path) : ['']
            );
            setSelectedTags(limitTags(parsed.tags));
            // GitHub-import always lands at tracking_mode='manual' (D-05).
            setTrackingMode(parsed.tracking_mode);
            setTrackingOverridden(true);
            // Hidden auto-fill field; not surfaced as a form input today
            // (D-05 keeps it implicit). Carried into the submit body via
            // importMeta below.
            setClassification(parsed.classification);
            setImportMeta(meta);
            setShowImportFromGitHub(false);
          }}
        />
      )}
    </>
  );
}
