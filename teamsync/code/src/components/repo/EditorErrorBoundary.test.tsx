// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { EditorErrorBoundary } from './EditorErrorBoundary';

function ThrowingChild({ message = 'editor exploded' }: { message?: string }): React.ReactElement {
  throw new Error(message);
}

describe('EditorErrorBoundary (Plan 15-08 T08-3 — D-14)', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // React logs error boundary catches to console.error; suppress in test
    // output but still observe the boundary's own console.error call.
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('renders children when no error', () => {
    render(
      <EditorErrorBoundary>
        <div>Hello editor</div>
      </EditorErrorBoundary>,
    );
    expect(screen.getByText('Hello editor')).toBeDefined();
  });

  it('renders default fallback when child throws during render', () => {
    render(
      <EditorErrorBoundary>
        <ThrowingChild />
      </EditorErrorBoundary>,
    );
    expect(screen.getByText(/Editor crashed; reload to recover/i)).toBeDefined();
    // Child no longer in document
    expect(screen.queryByText(/some-child-content/i)).toBeNull();
  });

  it('renders custom fallback when fallback prop is provided', () => {
    render(
      <EditorErrorBoundary fallback={<div>custom-fallback-text</div>}>
        <ThrowingChild />
      </EditorErrorBoundary>,
    );
    expect(screen.getByText('custom-fallback-text')).toBeDefined();
    expect(screen.queryByText(/Editor crashed/i)).toBeNull();
  });

  it('componentDidCatch logs to console.error with [EditorErrorBoundary] tag', () => {
    render(
      <EditorErrorBoundary>
        <ThrowingChild message="boom-test" />
      </EditorErrorBoundary>,
    );
    // The boundary's componentDidCatch should have logged at least once with
    // its tag. React itself ALSO logs its own error breadcrumbs.
    const boundaryLog = consoleErrorSpy.mock.calls.find((args: unknown[]) =>
      String(args[0]).includes('[EditorErrorBoundary]'),
    );
    expect(boundaryLog).toBeDefined();
  });

  it('Reload button calls window.location.reload', () => {
    // Mock reload via Object.defineProperty (read-only property in jsdom).
    const reloadMock = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, reload: reloadMock },
    });

    render(
      <EditorErrorBoundary>
        <ThrowingChild />
      </EditorErrorBoundary>,
    );
    fireEvent.click(screen.getByText(/Reload page/i));
    expect(reloadMock).toHaveBeenCalledTimes(1);
  });
});
