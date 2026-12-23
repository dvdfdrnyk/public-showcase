import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock fs
vi.mock('fs', () => ({
  default: {
    readFileSync: vi.fn().mockReturnValue('# Progress Report Guide\nWrite concise synopses.'),
  },
}));

// Keep a stable reference to mockCreate
const mockCreate = vi.fn();

// Mock the Anthropic SDK with a class so `new Anthropic()` works
vi.mock('@anthropic-ai/sdk', () => {
  return {
    default: class MockAnthropic {
      messages = { create: mockCreate };
    },
  };
});

import { generateSynopsis } from './synopsis';

const SAMPLE_CHANGES = [
  {
    path: 'src/index.ts',
    action: 'modified' as const,
    lines_changed: null,
    contributor_id: null,
    contributor_name: 'Alice',
  },
];

beforeEach(() => {
  mockCreate.mockClear();
  process.env.ANTHROPIC_API_KEY = 'test-key-123';
});

afterEach(() => {
  delete process.env.ANTHROPIC_API_KEY;
});

describe('generateSynopsis', () => {
  it('returns null when Anthropic SDK throws — does not re-throw', async () => {
    mockCreate.mockRejectedValueOnce(new Error('Network error'));

    const result = await generateSynopsis('My Project', SAMPLE_CHANGES, ['Alice']);
    expect(result).toBeNull();
  });

  it('returns a non-empty string when Anthropic API call succeeds', async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'Alice updated the main entry point.' }],
    });

    const result = await generateSynopsis('My Project', SAMPLE_CHANGES, ['Alice']);
    expect(result).toBe('Alice updated the main entry point.');
  });

  it('cuts an AI synopsis longer than TEXT.synopsis to the limit, never through a surrogate pair', async () => {
    const { TEXT } = await import('@/lib/limits');
    mockCreate.mockResolvedValueOnce({ content: [{ type: 'text', text: 'y'.repeat(TEXT.synopsis + 10) }] });
    expect(await generateSynopsis('My Project', SAMPLE_CHANGES, ['Alice'])).toBe('y'.repeat(TEXT.synopsis));

    const { clampSynopsis } = await import('./synopsis');
    expect(clampSynopsis('short')).toBe('short');
    // An emoji straddling the cut is dropped whole.
    const straddling = `${'a'.repeat(TEXT.synopsis - 1)}😀tail`;
    expect(clampSynopsis(straddling)).toBe('a'.repeat(TEXT.synopsis - 1));
  });

  it('passes projectTitle and contributorNames into the API prompt', async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'Synopsis text' }],
    });

    await generateSynopsis('Team Dashboard', SAMPLE_CHANGES, ['Bob', 'Carol']);

    expect(mockCreate).toHaveBeenCalledOnce();
    const callArg = mockCreate.mock.calls[0][0];
    expect(callArg.messages[0].content).toContain('Team Dashboard');
    expect(callArg.messages[0].content).toContain('Bob');
    expect(callArg.messages[0].content).toContain('Carol');
  });
});
