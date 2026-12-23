'use client';

/**
 * A repo file named on an issue: a context file or a backlink (v2.0.10 row 8,
 * C2: "Repo tab at that file"). It opens the project's Repo tab at the file,
 * in the same tab, when the repo holds the file; otherwise the file on GitHub
 * in a new tab. Whether the repo holds it comes from the repo's cached file
 * list, read as a lazy check after the page has drawn (./link-checks.ts), one
 * request per project.
 *
 * In the demo copy a file the sample repo doesn't hold is plain text, and
 * tapping it shows the approved toast: "Demo copy: this file is in a sample
 * repo that only exists in this demo, so there is no page to open." The demo
 * never opens GitHub.
 *
 * Carries the release check's hooks: `data-testid` (`context-file` for a
 * context file) and `data-path`, plus `data-link` (pending, teamsync, github
 * or demo-text).
 */

import { useEffect, useState, type ReactNode } from 'react';
import { showDemoToast, useIsDemo } from '@/components/demo/demo-client';
import { DEMO_FILE_LINK_TOAST } from '@/lib/demo';
import { isOpenableRepoPath } from '@/lib/github-links';
import { DemoLinkText } from './GithubLink';
import { loadRepoPaths, peekRepoPaths } from './link-checks';

/** Whether a file opens in TeamSync: unchecked yet, held by the repo, or not. */
export type RepoFileState = 'pending' | 'exists' | 'missing';

/**
 * The project repo's file list, as a lazy check: undefined until it answers,
 * null when it can't be read (no repo, no access), else the paths.
 */
export function useRepoFileSet(projectId: string): ReadonlySet<string> | null | undefined {
  const [known, setKnown] = useState<{ id: string; files: ReadonlySet<string> | null | undefined }>(() => ({
    id: projectId,
    files: peekRepoPaths(projectId),
  }));
  useEffect(() => {
    let live = true;
    void loadRepoPaths(projectId).then((files) => {
      if (live) setKnown({ id: projectId, files });
    });
    return () => {
      live = false;
    };
  }, [projectId]);
  return known.id === projectId ? known.files : undefined;
}

/** A file's state from the repo's file list (undefined: not checked yet). */
export function repoFileState(files: ReadonlySet<string> | null | undefined, path: string): RepoFileState {
  if (files === undefined) return 'pending';
  return files?.has(path) && isOpenableRepoPath(path) ? 'exists' : 'missing';
}

interface RepoFileLinkProps {
  path: string;
  state: RepoFileState;
  /** Opens the file (the issue view decides where: the Repo tab or GitHub). */
  onOpen?: () => void;
  className?: string;
  /** The plain-text look in the demo copy. */
  plainClassName?: string;
  style?: React.CSSProperties;
  title?: string;
  testId?: string;
  children: ReactNode;
}

export default function RepoFileLink({
  path,
  state,
  onOpen,
  className,
  plainClassName,
  style,
  title,
  testId,
  children,
}: RepoFileLinkProps) {
  const demo = useIsDemo();
  if (demo && state === 'missing') {
    return (
      <DemoLinkText
        testId={testId}
        path={path}
        className={plainClassName}
        onTap={() => showDemoToast(DEMO_FILE_LINK_TOAST)}
      >
        {children}
      </DemoLinkText>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      className={className}
      style={style}
      title={title}
      data-testid={testId}
      data-path={path}
      data-link={state === 'exists' ? 'teamsync' : state === 'pending' ? 'pending' : 'github'}
    >
      {children}
    </button>
  );
}
