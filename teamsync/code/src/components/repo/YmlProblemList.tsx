'use client';

import { ymlProblemSentence, type YmlProblem } from '@/lib/yml-problem-text';

/**
 * The problems in a repository's own `.team-sync.yml`, one approved sentence
 * each (lib/yml-problem-text.ts). Shown in the import modal and under the
 * InvalidYmlBanner: the one exception to the no-detail rule (David,
 * 2026-12-21), because they describe the user's own file so they can fix it.
 * The validator's own messages and codes never render.
 */
export function YmlProblemList({ problems }: { problems: readonly YmlProblem[] }) {
  if (problems.length === 0) return null;
  return (
    <ul className="space-y-1 pl-4 list-disc" data-testid="yml-problems">
      {problems.map((problem, idx) => (
        <li key={`${problem.code}-${idx}`}>{ymlProblemSentence(problem)}</li>
      ))}
    </ul>
  );
}

export default YmlProblemList;
