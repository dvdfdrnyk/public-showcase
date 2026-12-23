/**
 * What the memory library is for, shown on the Memory page in the demo copy
 * (app/memory/page.tsx), where a visitor meets it for the first time and the
 * library is a sample (src/demo/memory/).
 */

// PLACEHOLDER TEXT (memory demo, for David's text pass)
export const MEMORY_LIBRARY_ABOUT = [
  // David (2026-12-20): say plainly that the real library is not connected and these are samples,
  // and put that first, ahead of the explanation.
  'This demo is not connected to a real memory library, so the memories below are samples. In TeamSync, the library lives in a GitHub repository that your team shares, and a team admin chooses which one.',
  'The memory library holds the memories your team shares with Claude Code. A memory is a short note that Claude Code reads while it works, such as your coding conventions, a review checklist or how to write a commit message.',
  "Your team curates the library together. Each person composes a pack from it and imports the pack into a project's repository, so everyone on the project works from the same notes.",
] as const;

export default function MemoryLibraryAbout() {
  return (
    <div data-testid="memory-library-about" className="mb-4 max-w-prose space-y-2">
      {MEMORY_LIBRARY_ABOUT.map((text) => (
        <p key={text} className="text-[13px]/[18px] text-[#A39C8F]">
          {text}
        </p>
      ))}
    </div>
  );
}
