import fs from 'fs';
import path from 'path';
import Anthropic from '@anthropic-ai/sdk';
import { FileChange } from './git-detection';
import { isDemoMode } from '@/lib/demo';
import { AI_TIMEOUT_MS } from '@/lib/outbound';
import { TEXT } from '@/lib/limits';

const MODEL = 'claude-sonnet-4-20250514';
const MAX_TOKENS = 500;

/**
 * A synopsis written by someone else (the AI, a committed changelog) cut to
 * TEXT.synopsis characters, never through a surrogate pair. Text a member
 * types over the limit is refused instead; text from a third party is kept,
 * shortened.
 */
export function clampSynopsis(text: string): string {
  if (text.length <= TEXT.synopsis) return text;
  let end = TEXT.synopsis;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return text.slice(0, end).trimEnd();
}

export async function generateSynopsis(
  projectTitle: string,
  fileChanges: FileChange[],
  contributorNames: string[],
): Promise<string | null> {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  // Demo kill-switch: never call Anthropic in demo mode, even with a key set.
  if (isDemoMode()) return null;

  let guide: string;
  try {
    guide = fs.readFileSync(
      path.join(process.cwd(), 'progress-report-guide.md'),
      'utf-8',
    );
  } catch {
    guide = 'Write a concise synopsis of the file changes listed.';
  }

  const uniqueContributors = [...new Set(contributorNames.filter(Boolean))];
  const userContent = [
    `Generate a progress report synopsis for project "${projectTitle}".`,
    `Contributors: ${uniqueContributors.length > 0 ? uniqueContributors.join(', ') : 'Unknown'}`,
    '',
    'File changes:',
    JSON.stringify(
      fileChanges.map((c) => ({
        path: c.path,
        action: c.action,
        contributor: c.contributor_name ?? 'Unknown',
      })),
      null,
      2,
    ),
  ].join('\n');

  try {
    // Bounded: one request at most AI_TIMEOUT_MS, one retry (lib/outbound.ts).
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: AI_TIMEOUT_MS, maxRetries: 1 });
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: guide,
      messages: [{ role: 'user', content: userContent }],
    });
    const block = response.content[0];
    return block.type === 'text' ? clampSynopsis(block.text) : null;
  } catch (err) {
    console.error('[synopsis] Anthropic API error:', err instanceof Error ? err.message : err);
    return null;
  }
}
