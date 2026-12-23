// @vitest-environment jsdom
/**
 * Modules: the "Install from a repo URL" field holds at most a module source
 * URL as the server stores it (TEXT.moduleSourceUrl).
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import ModuleListPanel from './ModuleListPanel';
import { TEXT } from '@/lib/limits';

vi.mock('@/hooks/useModuleInstalls', () => ({
  useModuleInstalls: () => ({ modules: [], refetch: vi.fn() }),
}));

afterEach(() => cleanup());

describe('ModuleListPanel', () => {
  it('the repo URL field holds at most TEXT.moduleSourceUrl (2,048) characters', () => {
    render(<ModuleListPanel />);
    expect((screen.getByPlaceholderText('github.com/owner/repo') as HTMLInputElement).maxLength).toBe(TEXT.moduleSourceUrl);
    expect(TEXT.moduleSourceUrl).toBe(2048);
  });
});
