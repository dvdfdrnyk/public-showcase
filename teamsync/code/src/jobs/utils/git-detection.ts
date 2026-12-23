import { execFileSync } from 'child_process';
import { connectDB } from '@/lib/db';
import { isSafeTrackedPath, realPathInsideRoot, realTrackedRoot } from '@/lib/tracked-paths';
import Account from '@/models/Account';

export interface FileChange {
  path: string;
  action: 'added' | 'modified' | 'deleted';
  lines_changed: number | null;
  contributor_id: string | null;
  contributor_name: string | null;
}

interface RawCommit {
  hash: string;
  authorEmail: string;
  authorName: string;
  files: Array<{ action: 'added' | 'modified' | 'deleted'; path: string }>;
}

function parseGitLog(raw: string): RawCommit[] {
  if (!raw.trim()) return [];

  const commits: RawCommit[] = [];
  let current: RawCommit | null = null;

  for (const line of raw.split('\n')) {
    if (line.startsWith('COMMIT:')) {
      if (current) commits.push(current);
      const [, hash, authorEmail, authorName] = line.split(/[:|]/);
      current = { hash, authorEmail: authorEmail ?? '', authorName: authorName ?? '', files: [] };
    } else if (current && line.match(/^[AMD]\t/)) {
      const [statusLetter, ...pathParts] = line.split('\t');
      const filePath = pathParts.join('\t');
      const actionMap: Record<string, 'added' | 'modified' | 'deleted'> = {
        A: 'added',
        M: 'modified',
        D: 'deleted',
      };
      const action = actionMap[statusLetter] ?? 'modified';
      current.files.push({ action, path: filePath });
    }
  }
  if (current) commits.push(current);
  return commits;
}

export async function detectGitChanges(
  repoPath: string,
  branch?: string | null,
): Promise<FileChange[]> {
  // The path and branch come from a project a member edited. Re-check them
  // (older documents were never validated), then run git WITHOUT a shell:
  // every value is its own argument, so nothing in it is ever parsed as shell
  // syntax, and the branch rule refuses anything git could read as an option.
  if (!isSafeTrackedPath({ path: repoPath, type: 'git', branch })) return [];
  // Run git in the folder the path really names (links resolved), and only
  // when that folder is inside TRACKED_PATHS_ROOT: a link that leads out of the
  // root is skipped, like a folder that does not exist.
  const realRepo = realPathInsideRoot(repoPath);
  const realRoot = realTrackedRoot();
  if (!realRepo || !realRoot) return [];

  let raw = '';
  try {
    const args = ['-C', realRepo, 'log', '--since=1 day ago', '--name-status', '--format=COMMIT:%H|%ae|%an'];
    if (branch) args.push(branch);
    // GIT_CEILING_DIRECTORIES: when the folder is not a repository itself, git
    // looks for one in the folders above it, but never in the root or above,
    // so it cannot reach a repository outside TRACKED_PATHS_ROOT.
    raw = execFileSync('git', args, {
      encoding: 'utf-8',
      timeout: 30_000,
      windowsHide: true,
      env: { ...process.env, GIT_CEILING_DIRECTORIES: realRoot },
    });
  } catch {
    // git repo not found, no git installed, or path invalid — skip silently
    return [];
  }

  const commits = parseGitLog(raw);
  if (commits.length === 0) return [];

  await connectDB();
  const accounts = await Account.find({}, { email: 1, name: 1 }).lean();
  const emailMap = new Map(accounts.map((a) => [a.email.toLowerCase(), a]));

  const changes: FileChange[] = [];
  for (const commit of commits) {
    const account = emailMap.get(commit.authorEmail.toLowerCase()) ?? null;
    for (const file of commit.files) {
      changes.push({
        path: file.path,
        action: file.action,
        lines_changed: null,
        contributor_id: account ? account._id.toString() : null,
        contributor_name: account ? account.name : commit.authorName || null,
      });
    }
  }

  // Deduplicate: last write per path wins (most recent commit action)
  const seen = new Map<string, FileChange>();
  for (const change of changes) {
    seen.set(change.path, change);
  }
  return Array.from(seen.values());
}
